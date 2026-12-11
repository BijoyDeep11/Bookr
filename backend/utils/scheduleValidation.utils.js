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

export {
    isValidTime,
    hasOverlappingIntervals,
    validateBusinessHours,
    validateWeeklyBusinessHours
};