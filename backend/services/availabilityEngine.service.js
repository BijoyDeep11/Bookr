import pool from "../db/pool.js";
import { getStaffAvailability } from "./staffAvailability.service.js";
import { getOccupiedBookings } from "../repositories/booking.repository.js";
import { getServiceBookingConfig } from "./service.service.js";

import {
    shiftDate,
    normalizeIntervals,
    normalizeException,
    shiftIntervals,
    mergeIntervals,
    subtractIntervals,
    intersectIntervals,
    getLocalMidnight,
    normalizeBookingInterval,
    generateSlots,
    minutesToTimestamp,
    getLocalDate,
    timestampToMinutes
} from "../utils/availability.utils.js";

// ==========================================
// GET AVAILABILITY CONTEXT
// ==========================================

const getAvailabilityContext = async (
    staffId,
    date,
    db = pool
) => {
    const previousDate = shiftDate(date, -1);
    const followingDate = shiftDate(date, 1);

    let previous;
    let current;
    let following;

    if (db === pool) {
        // Parallel queries for normal API requests
        [previous, current, following] = await Promise.all([
            getStaffAvailability(
                staffId,
                previousDate,
                db
            ),
            getStaffAvailability(
                staffId,
                date,
                db
            ),
            getStaffAvailability(
                staffId,
                followingDate,
                db
            )
        ]);
    } else {
        // Sequential queries inside an existing transaction
        previous = await getStaffAvailability(
            staffId,
            previousDate,
            db
        );

        current = await getStaffAvailability(
            staffId,
            date,
            db
        );

        following = await getStaffAvailability(
            staffId,
            followingDate,
            db
        );
    }

    if (!previous || !current || !following) {
        return null;
    }

    return {
        staffId,
        locationId: current.locationId,
        requestedDate: date,
        days: [
            {
                date: previousDate,
                dayOffset: -1,
                ...previous
            },
            {
                date,
                dayOffset: 0,
                ...current
            },
            {
                date: followingDate,
                dayOffset: 1,
                ...following
            }
        ]
    };
};

// ==========================================
// CALCULATE EFFECTIVE AVAILABILITY
// ==========================================

const calculateEffectiveAvailability = (context) => {
    const staffIntervals = [];
    const locationIntervals = [];
    const additionalIntervals = [];
    const unavailableIntervals = [];

    for (const day of context.days) {
        const { dayOffset } = day;

        // Normalize and shift recurring staff schedules
        staffIntervals.push(
            ...shiftIntervals(
                normalizeIntervals(day.intervals),
                dayOffset
            )
        );

        // Normalize and shift location operating hours
        locationIntervals.push(
            ...shiftIntervals(
                normalizeIntervals(day.locationIntervals),
                dayOffset
            )
        );

        // Process date-specific exceptions
        for (const exception of day.exceptions) {
            const normalized = normalizeException(exception);

            const [shifted] = shiftIntervals(
                [normalized],
                dayOffset
            );

            if (exception.exception_type === "available") {
                additionalIntervals.push(shifted);
            }

            if (exception.exception_type === "unavailable") {
                unavailableIntervals.push(shifted);
            }
        }
    }

    // Step 1: Combine normal and additional availability
    const combinedAvailability = mergeIntervals([
        ...staffIntervals,
        ...additionalIntervals
    ]);

    // Step 2: Remove emergency leave and unavailability
    const adjustedAvailability = subtractIntervals(
        combinedAvailability,
        unavailableIntervals
    );

    // Step 3: Restrict availability to location hours
    const effectiveAvailability = intersectIntervals(
        adjustedAvailability,
        mergeIntervals(locationIntervals)
    );

    // Step 4: Retain the requested and following day
    return intersectIntervals(
        effectiveAvailability,
        [{ start: 0, end: 2880 }]
    );
};

// ==========================================
// GET EFFECTIVE AVAILABILITY
// ==========================================

const getEffectiveAvailability = async (
    staffId,
    date,
    db = pool
) => {
    const context = await getAvailabilityContext(
        staffId,
        date,
        db
    );

    if (!context) {
        return null;
    }

    const intervals = calculateEffectiveAvailability(context);

    return {
        staffId,
        locationId: context.locationId,
        date,
        intervals
    };
};

// ==========================================
// GET FREE AVAILABILITY
// ==========================================

const getFreeAvailability = async (staffId, date) => {
    // 1. Calculate effective staff availability
    const effectiveAvailability = await getEffectiveAvailability(
        staffId,
        date
    );

    if (!effectiveAvailability) {
        return null;
    }

    // 2. Define the booking retrieval window
    const windowStart = getLocalMidnight(date);

    const windowEnd = getLocalMidnight(
        shiftDate(date, 2)
    );

    // 3. Retrieve existing occupied bookings
    const occupiedBookings = await getOccupiedBookings(
        staffId,
        windowStart,
        windowEnd
    );

    // 4. Convert booking timestamps into numerical intervals
    const occupiedIntervals = occupiedBookings.map(
        booking => normalizeBookingInterval(booking, date)
    );

    // 5. Merge occupied intervals
    const mergedOccupiedIntervals = mergeIntervals(
        occupiedIntervals
    );

    // 6. Subtract occupied intervals from effective availability
    const freeIntervals = subtractIntervals(
        effectiveAvailability.intervals,
        mergedOccupiedIntervals
    );

    // 7. Return free availability
    return {
        staffId,
        locationId: effectiveAvailability.locationId,
        date,
        intervals: freeIntervals
    };
};

// ==========================================
// GET BOOKABLE SLOTS
// ==========================================

const getBookableSlots = async (staffId, serviceId, date) => {
    // 1. Retrieve service configuration
    const config = await getServiceBookingConfig(
        staffId,
        serviceId
    );

    if (!config) {
        return {
            error: "Staff member or service not found",
            statusCode: 404
        };
    }

    // 2. Validate staff eligibility
    if (!config.staff_provides_service) {
        return {
            error: "Staff member does not provide this service",
            statusCode: 400
        };
    }

    // 3. Validate location eligibility
    if (!config.location_offers_service) {
        return {
            error: "Service is not offered at this location",
            statusCode: 400
        };
    }

    // 4. Retrieve service scheduling parameters
    const duration = config.duration;
    const bufferAfter = config.buffer_after;
    const slotIncrement = 15;

    // Validate service scheduling configuration
    if (
        !Number.isInteger(duration) ||
        duration <= 0 ||
        !Number.isInteger(bufferAfter) ||
        bufferAfter < 0 ||
        duration + bufferAfter > 1440
    ) {
        return {
            error: "Invalid service scheduling configuration",
            statusCode: 500
        };
    }

    // 5. Calculate free staff availability
    const freeAvailability = await getFreeAvailability(
        staffId,
        date
    );

    if (!freeAvailability) {
        return {
            error: "Staff member not found",
            statusCode: 404
        };
    }

    // 6. Generate service-specific appointment slots
    const generatedSlots = generateSlots(
        freeAvailability.intervals,
        duration,
        bufferAfter,
        slotIncrement
    );

    // 7. Capture the current timestamp
    const now = Date.now();

    // 8. Format timestamps and remove past slots
    const slots = generatedSlots
        .map(slot => ({
            startTime: minutesToTimestamp(
                slot.start,
                date
            ),
            endTime: minutesToTimestamp(
                slot.end,
                date
            )
        }))
        .filter(slot =>
            new Date(slot.startTime).getTime() > now
        );

    // 9. Return service-specific availability
    return {
        staffId,
        serviceId,
        locationId: freeAvailability.locationId,
        date,
        serviceName: config.service_name,
        duration,
        bufferAfter,
        price: config.price,
        slotIncrement,
        totalSlots: slots.length,
        slots
    };
};

const validateBookingSchedule = async (
    staffId,
    startTime,
    endTime,
    bufferAfter,
    db = pool
) => {
    // 1. Determine the local booking date
    const date = getLocalDate(startTime);

    // 2. Convert timestamps into numerical intervals
    const start = timestampToMinutes(
        startTime,
        date
    );

    const end = timestampToMinutes(
        endTime,
        date
    );

    const occupiedUntil = end + bufferAfter;

    // 3. Validate the booking interval
    if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        start >= 1440 ||
        end <= start ||
        !Number.isInteger(bufferAfter) ||
        bufferAfter < 0 ||
        occupiedUntil - start > 1440
    ) {
        return {
            error: "Invalid booking interval",
            statusCode: 400
        };
    }

    // 4. Validate slot alignment
    const slotIncrement = 15;

    if (start % slotIncrement !== 0) {
        return {
            error: "Booking must start on a valid 15-minute slot",
            statusCode: 400
        };
    }

    // 5. Retrieve effective staff availability
    const availability = await getEffectiveAvailability(
        staffId,
        date,
        db
    );

    if (!availability) {
        return {
            error: "Staff member not found",
            statusCode: 404
        };
    }

    // 6. Check complete appointment containment
    const fitsWithinAvailability =
        availability.intervals.some(interval =>
            start >= interval.start &&
            occupiedUntil <= interval.end
        );

    if (!fitsWithinAvailability) {
        return {
            error: "The appointment and required buffer do not fit within staff working hours",
            statusCode: 409
        };
    }

    // 7. Return successful validation
    return {
        valid: true
    };
};

// ==========================================
// EXPORTS
// ==========================================

export {
    getAvailabilityContext,
    calculateEffectiveAvailability,
    getEffectiveAvailability,
    getFreeAvailability,
    getBookableSlots
};