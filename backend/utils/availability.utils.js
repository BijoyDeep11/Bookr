const timeToMinutes = (time) => {
    const [hours, minutes, seconds = 0] = time.split(":").map(Number);

    return hours * 60 + minutes + seconds / 60;
};

const minutesToTime = (minutes) => {
    const totalSeconds = Math.round(minutes * 60);

    const hours = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    return [
        hours,
        mins,
        seconds
    ].map(value => String(value).padStart(2, "0")).join(":");
};

const subtractInterval = (interval, unavailable) => {
    const { start, end } = interval;

    const {
        start: unavailableStart,
        end: unavailableEnd
    } = unavailable;

    // Case 1: No overlap
    if (unavailableEnd <= start || unavailableStart >= end) {
        return [interval];
    }

    const result = [];

    // Preserve the available portion before the exception
    if (unavailableStart > start) {
        result.push({
            start,
            end: unavailableStart
        });
    }

    // Preserve the available portion after the exception
    if (unavailableEnd < end) {
        result.push({
            start: unavailableEnd,
            end
        });
    }

    return result;
};

const subtractIntervals = (intervals, unavailableIntervals) => {
    let result = [...intervals];

    for (const unavailable of unavailableIntervals) {
        result = result.flatMap(interval =>
            subtractInterval(interval, unavailable)
        );
    }

    return result;
};

const mergeIntervals = (intervals) => {
    if (intervals.length === 0) {
        return [];
    }

    // Sort intervals by their starting time
    const sorted = [...intervals].sort(
        (a, b) => a.start - b.start
    );

    const merged = [{ ...sorted[0] }];

    for (let i = 1; i < sorted.length; i++) {
        const current = sorted[i];
        const last = merged[merged.length - 1];

        // Overlapping or adjacent intervals
        if (current.start <= last.end) {
            last.end = Math.max(last.end, current.end);
        } else {
            // Separate interval
            merged.push({ ...current });
        }
    }

    return merged;
};

const normalizeInterval = (interval) => {
    const {
        start_time,
        end_time,
        is_24_hours = false
    } = interval;

    // Handle 24-hour operating schedules
    if (is_24_hours) {
        return {
            start: 0,
            end: 1440
        };
    }

    const start = timeToMinutes(start_time);
    let end = timeToMinutes(end_time);

    // Handle overnight intervals
    if (end < start) {
        end += 1440;
    }

    return {
        start,
        end
    };
};

const normalizeIntervals = (intervals) => {
    return intervals.map(normalizeInterval);
};

const shiftIntervals = (intervals, dayOffset) => {
    const offset = dayOffset * 1440;

    return intervals.map(({ start, end }) => ({
        start: start + offset,
        end: end + offset
    }));
};

const intersectIntervals = (firstIntervals, secondIntervals) => {
    const result = [];

    for (const first of firstIntervals) {
        for (const second of secondIntervals) {
            const start = Math.max(first.start, second.start);
            const end = Math.min(first.end, second.end);

            if (start < end) {
                result.push({
                    start,
                    end
                });
            }
        }
    }

    return mergeIntervals(result);
};

const shiftDate = (date, dayOffset) => {
    const result = new Date(`${date}T00:00:00.000Z`);

    result.setUTCDate(result.getUTCDate() + dayOffset);

    return result.toISOString().slice(0, 10);
};

const normalizeException = (exception) => {
    // Handle full-day exceptions
    if (
        exception.start_time === null &&
        exception.end_time === null
    ) {
        return {
            start: 0,
            end: 1440
        };
    }

    return normalizeInterval(exception);
};

// ==========================================
// TIMEZONE-AWARE TIMESTAMP CONVERSION
// ==========================================

const getLocalMidnight = (date) => {
    // Bookr V1 uses Indian Standard Time (UTC+05:30)
    return new Date(`${date}T00:00:00+05:30`);
};

const timestampToMinutes = (timestamp, date) => {
    const midnight = getLocalMidnight(date);
    const target = new Date(timestamp);

    // Calculate minutes relative to local midnight
    return (
        target.getTime() - midnight.getTime()
    ) / 60000;
};

const normalizeBookingInterval = (booking, date) => {
    return {
        start: timestampToMinutes(
            booking.start_time,
            date
        ),
        end: timestampToMinutes(
            booking.occupied_until,
            date
        )
    };
};

const generateSlots = (
    freeIntervals,
    duration,
    bufferAfter = 0,
    slotIncrement = 15
) => {
    // 1. Validate scheduling parameters
    if (
        !Number.isInteger(duration) ||
        duration <= 0 ||
        !Number.isInteger(bufferAfter) ||
        bufferAfter < 0 ||
        !Number.isInteger(slotIncrement) ||
        slotIncrement <= 0
    ) {
        throw new Error("Invalid slot generation parameters");
    }

    // 2. Calculate total required occupancy
    const requiredTime = duration + bufferAfter;

    if (requiredTime > 1440) {
        throw new Error(
            "Total occupancy cannot exceed 24 hours"
        );
    }

    const slots = [];

    // 3. Process each continuous free interval
    for (const interval of mergeIntervals(freeIntervals)) {

        // Align the first slot with the slot increment
        let slotStart =
            Math.ceil(
                Math.max(interval.start, 0) / slotIncrement
            ) * slotIncrement;

        // 4. Generate valid slots
        while (
            slotStart < 1440 &&
            slotStart + requiredTime <= interval.end
        ) {
            const slotEnd = slotStart + duration;

            const occupiedUntil = slotEnd + bufferAfter;

            slots.push({
                start: slotStart,
                end: slotEnd,
                occupiedUntil
            });

            // Move to the next possible start time
            slotStart += slotIncrement;
        }
    }

    return slots;
};

const minutesToTimestamp = (minutes, date) => {
    const midnight = getLocalMidnight(date);

    return new Date(
        midnight.getTime() + minutes * 60000
    ).toISOString();
};

const getLocalDate = (timestamp) => {
    const date = new Date(timestamp);

    // Bookr V1 uses Indian Standard Time
    const offsetMinutes = 330;

    const localDate = new Date(
        date.getTime() + offsetMinutes * 60000
    );

    return localDate.toISOString().slice(0, 10);
};

// ==========================================
// EXPORTS
// ==========================================

export {
    timeToMinutes,
    minutesToTime,
    subtractInterval,
    subtractIntervals,
    mergeIntervals,
    normalizeInterval,
    normalizeIntervals,
    shiftIntervals,
    intersectIntervals,
    shiftDate,
    normalizeException,
    getLocalMidnight,
    timestampToMinutes,
    normalizeBookingInterval,
    generateSlots,
    minutesToTimestamp,
    getLocalDate
};