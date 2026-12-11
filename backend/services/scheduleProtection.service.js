import pool from "../db/pool.js";

import {
    getActiveConfirmedBookingsByLocation
} from "../repositories/booking.repository.js";

import {
    validateBookingSchedule
} from "./availabilityEngine.service.js";

const validateExistingBookings = async (
    locationId,
    db = pool
) => {
    const bookings =
        await getActiveConfirmedBookingsByLocation(
            locationId,
            db
        );

    const affectedBookings = [];

    for (const booking of bookings) {
        const validation = await validateBookingSchedule(
            booking.staff_id,
            booking.start_time,
            booking.end_time,
            booking.buffer_after,
            db
        );

        if (validation.error) {
            affectedBookings.push({
                bookingId: booking.id,
                staffId: booking.staff_id,
                serviceId: booking.service_id,
                startTime: booking.start_time,
                endTime: booking.end_time,
                occupiedUntil: booking.occupied_until,
                reason: validation.error
            });
        }
    }

    if (affectedBookings.length > 0) {
        return {
            error: "Schedule modification conflicts with existing bookings",
            statusCode: 409,
            affectedBookings
        };
    }

    return { valid: true };
};

export {
    validateExistingBookings
};