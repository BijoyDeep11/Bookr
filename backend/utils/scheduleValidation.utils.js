import {
    timeToMinutes,
    normalizeInterval
} from "./availability.utils.js";


const isValidTime = (time) => {
    if (typeof time !== "string") {
        return false;
    }

    const timeRegex =
        /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;

    return timeRegex.test(time);
};

const hasOverlappingIntervals = (intervals) => {
    const sorted = [...intervals].sort(
        (a, b) => a.start - b.start
    );

    for (let i = 1; i < sorted.length; i++) {
        if (sorted[i].start < sorted[i - 1].end) {
            return true;
        }
    }

    return false;
};

const validateBusinessHours = (intervals) => {
    if (!Array.isArray(intervals)) {
        return {
            error: "Intervals must be an array"
        };
    }

    const normalizedIntervals = [];

    for (const interval of intervals) {
        if (
            !interval ||
            typeof interval !== "object" ||
            Array.isArray(interval)
        ) {
            return {
                error: "Invalid business hours interval"
            };
        }

        const {
            is_24_hours,
            open_time,
            close_time
        } = interval;

        if (typeof is_24_hours !== "boolean") {
            return {
                error: "is_24_hours must be a boolean"
            };
        }

        if (is_24_hours) {
            if (intervals.length !== 1) {
                return {
                    error: "24-hour opening cannot coexist with other intervals"
                };
            }

            if (
                open_time != null ||
                close_time != null
            ) {
                return {
                    error: "24-hour opening must not contain opening or closing times"
                };
            }

            return { valid: true };
        }

        if (
            !isValidTime(open_time) ||
            !isValidTime(close_time)
        ) {
            return {
                error: "Invalid opening or closing time"
            };
        }

        if (
            timeToMinutes(open_time) ===
            timeToMinutes(close_time)
        ) {
            return {
                error: "Opening and closing times cannot be equal"
            };
        }

        normalizedIntervals.push(
            normalizeInterval({
                start_time: open_time,
                end_time: close_time
            })
        );
    }

    if (hasOverlappingIntervals(normalizedIntervals)) {
        return {
            error: "Business hours intervals cannot overlap"
        };
    }

    return { valid: true };
};

const validateWeeklyBusinessHours = (weeklyHours) => {
    const minutesPerDay = 1440;
    const minutesPerWeek = 10080;

    const weeklyIntervals = [];

    for (const interval of weeklyHours) {
        const normalized = normalizeInterval({
            start_time: interval.open_time,
            end_time: interval.close_time,
            is_24_hours: interval.is_24_hours
        });

        const offset =
            interval.day_of_week * minutesPerDay;

        weeklyIntervals.push({
            start: normalized.start + offset,
            end: normalized.end + offset
        });
    }

    // Handle intervals crossing the weekly boundary
    const extendedIntervals = [
        ...weeklyIntervals,
        ...weeklyIntervals.map(interval => ({
            start: interval.start + minutesPerWeek,
            end: interval.end + minutesPerWeek
        }))
    ];

    if (hasOverlappingIntervals(extendedIntervals)) {
        return {
            error: "Business hours overlap across weekdays"
        };
    }

    return { valid: true };
};

const validateStaffAvailabilityRules = (rules) => {
    if (!Array.isArray(rules)) {
        return {
            error: "Staff availability rules must be an array"
        };
    }

    const weeklyIntervals = [];

    for (const rule of rules) {
        if (
            !rule ||
            typeof rule !== "object" ||
            Array.isArray(rule)
        ) {
            return {
                error: "Invalid staff availability rule"
            };
        }

        const {
            day_of_week,
            start_time,
            end_time
        } = rule;

        // Validate weekday
        if (
            !Number.isInteger(day_of_week) ||
            day_of_week < 0 ||
            day_of_week > 6
        ) {
            return {
                error: "Invalid day of week"
            };
        }

        // Validate time format
        if (
            !isValidTime(start_time) ||
            !isValidTime(end_time)
        ) {
            return {
                error: "Invalid staff availability time"
            };
        }

        // Prevent zero-duration intervals
        if (
            timeToMinutes(start_time) ===
            timeToMinutes(end_time)
        ) {
            return {
                error: "Start and end times cannot be equal"
            };
        }

        // Convert to business hours format
        weeklyIntervals.push({
            day_of_week,
            is_24_hours: false,
            open_time: start_time,
            close_time: end_time
        });
    }

    // Reuse weekly overlap validation
    const validation =
        validateWeeklyBusinessHours(weeklyIntervals);

    if (validation.error) {
        return {
            error: "Staff availability rules cannot overlap"
        };
    }

    return { valid: true };
};

const isValidDate = (date) => {
    if (
        typeof date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date)
    ) {
        return false;
    }

    const parsedDate = new Date(
        `${date}T00:00:00.000Z`
    );

    if (Number.isNaN(parsedDate.getTime())) {
        return false;
    }

    return parsedDate.toISOString().slice(0, 10) === date
        && date.slice(0, 4) !== "0000";
};

const validateStaffException = (exception) => {
    if (
        !exception ||
        typeof exception !== "object" ||
        Array.isArray(exception)
    ) {
        return {
            error: "Invalid staff exception"
        };
    }

    const {
        exception_date,
        exception_type,
        start_time = null,
        end_time = null,
        reason = null
    } = exception;

    // 1. Validate exception date
    if (!isValidDate(exception_date)) {
        return {
            error: "Invalid exception date"
        };
    }

    // 2. Validate exception type
    if (
        !["available", "unavailable"].includes(
            exception_type
        )
    ) {
        return {
            error: "Invalid exception type"
        };
    }

    // 3. Both times must be provided or both null
    if (
        (start_time === null) !==
        (end_time === null)
    ) {
        return {
            error: "Start and end times must both be provided or both be null"
        };
    }

    // 4. Validate partial-day exception
    if (start_time !== null) {
        if (
            !isValidTime(start_time) ||
            !isValidTime(end_time)
        ) {
            return {
                error: "Invalid exception time"
            };
        }

        if (
            timeToMinutes(start_time) ===
            timeToMinutes(end_time)
        ) {
            return {
                error: "Start and end times cannot be equal"
            };
        }
    }

    // 5. Validate optional reason
    if (
        reason !== null &&
        (
            typeof reason !== "string" ||
            reason.length > 255
        )
    ) {
        return {
            error: "Reason must be a string of at most 255 characters"
        };
    }

    return { valid: true };
};

export {
    isValidTime,
    isValidDate,
    hasOverlappingIntervals,
    validateBusinessHours,
    validateWeeklyBusinessHours,
    validateStaffAvailabilityRules,
    validateStaffException
};