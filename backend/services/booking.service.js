import pool from "../db/pool.js";
import { getOccupiedBookings } from "../repositories/booking.repository.js";
import { validateBookingSchedule } from "./availabilityEngine.service.js";
import { lockLocationSchedule, lockLocationSchedules } from "../utils/locking.utils.js";

// ==========================================
// CREATE BOOKING
// ==========================================

const ALLOWED_STATUS_TRANSITIONS = {
    pending: ["confirmed", "cancelled"],
    confirmed: ["completed", "cancelled"],
    cancelled: [],
    completed: []
};

async function createBooking({
    customerId,
    serviceId,
    staffId,
    locationId,
    startTime,
    status
}) {
    const client = await pool.connect();

    const MAX_ATTEMPTS = 3;

    try {
        for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
            try {
                // 1. Start transaction
                await client.query("BEGIN");

                // Prevent concurrent modifications to the location schedule
                await lockLocationSchedule(locationId, client);

                // 2. Check customer
                const customer = await client.query(
                    `SELECT id FROM customers WHERE id = $1`,
                    [customerId]
                );

                if (customer.rows.length === 0) {
                    await client.query("ROLLBACK");

                    return {
                        error: "Customer not found",
                        statusCode: 404
                    };
                }

                // 3. Check staff
                const staff = await client.query(
                    `SELECT id, location_id FROM staff WHERE id = $1`,
                    [staffId]
                );

                if (staff.rows.length === 0) {
                    await client.query("ROLLBACK");

                    return {
                        error: "Staff member not found",
                        statusCode: 404
                    };
                }

                // 4. Check location
                const location = await client.query(
                    `SELECT id FROM locations WHERE id = $1`,
                    [locationId]
                );

                if (location.rows.length === 0) {
                    await client.query("ROLLBACK");

                    return {
                        error: "Location not found",
                        statusCode: 404
                    };
                }

                // 5. Check service and retrieve configuration
                const service = await client.query(
                    `SELECT
                        id,
                        duration,
                        price,
                        buffer_after
                     FROM services
                     WHERE id = $1`,
                    [serviceId]
                );

                if (service.rows.length === 0) {
                    await client.query("ROLLBACK");

                    return {
                        error: "Service not found",
                        statusCode: 404
                    };
                }

                // Retrieve trusted service configuration
                const {
                    duration,
                    price,
                    buffer_after: bufferAfter
                } = service.rows[0];

                // Validate service scheduling configuration
                if (
                    !Number.isInteger(duration) ||
                    duration <= 0 ||
                    !Number.isInteger(bufferAfter) ||
                    bufferAfter < 0 ||
                    duration + bufferAfter > 1440
                ) {
                    await client.query("ROLLBACK");

                    return {
                        error: "Invalid service scheduling configuration",
                        statusCode: 500
                    };
                }

                // Validate appointment start time
                if (typeof startTime !== "string") {
                    await client.query("ROLLBACK");

                    return {
                        error: "Invalid booking start time",
                        statusCode: 400
                    };
                }

                const start = new Date(startTime);

                if (Number.isNaN(start.getTime())) {
                    await client.query("ROLLBACK");

                    return {
                        error: "Invalid booking start time",
                        statusCode: 400
                    };
                }

                // Prevent bookings in the past
                if (start.getTime() <= Date.now()) {
                    await client.query("ROLLBACK");

                    return {
                        error: "Booking start time must be in the future",
                        statusCode: 400
                    };
                }

                // Calculate appointment end time
                const endTime = new Date(
                    start.getTime() + duration * 60000
                ).toISOString();

                // Normalize start time to UTC
                const normalizedStartTime = start.toISOString();

                // 6. Check whether staff belongs to location
                if (staff.rows[0].location_id !== locationId) {
                    await client.query("ROLLBACK");

                    return {
                        error: "Staff member does not belong to this location",
                        statusCode: 400
                    };
                }

                // 7. Check whether staff provides service
                const staffService = await client.query(
                    `SELECT 1
                     FROM staff_services
                     WHERE staff_id = $1 AND service_id = $2`,
                    [staffId, serviceId]
                );

                if (staffService.rows.length === 0) {
                    await client.query("ROLLBACK");

                    return {
                        error: "Staff member does not provide this service",
                        statusCode: 400
                    };
                }

                // 8. Check whether location offers service
                const locationService = await client.query(
                    `SELECT 1
                     FROM location_services
                     WHERE location_id = $1 AND service_id = $2`,
                    [locationId, serviceId]
                );

                if (locationService.rows.length === 0) {
                    await client.query("ROLLBACK");

                    return {
                        error: "This service is not available at this location",
                        statusCode: 400
                    };
                }

                // 8.1 Validate effective staff availability
                const scheduleValidation = await validateBookingSchedule(
                    staffId,
                    normalizedStartTime,
                    endTime,
                    bufferAfter,
                    client
                );

                if (scheduleValidation.error) {
                    await client.query("ROLLBACK");

                    return scheduleValidation;
                }

                // 9. Check booking conflicts including buffers
                if (status === "confirmed") {
                    const conflict = await client.query(
                        `SELECT id
                         FROM bookings
                         WHERE staff_id = $1
                         AND status IN ('confirmed', 'completed')
                         AND start_time < (
                             $3::timestamptz +
                             ($4::integer * INTERVAL '1 minute')
                         )
                         AND occupied_until > $2::timestamptz
                         LIMIT 1`,
                        [
                            staffId,
                            normalizedStartTime,
                            endTime,
                            bufferAfter
                        ]
                    );

                    if (conflict.rows.length > 0) {
                        await client.query("ROLLBACK");

                        return {
                            error: "This staff member is unavailable during the selected time or required buffer period",
                            statusCode: 409
                        };
                    }
                }

                // 10. Create booking
                const result = await client.query(
                    `INSERT INTO bookings (
                        customer_id,
                        service_id,
                        staff_id,
                        location_id,
                        start_time,
                        end_time,
                        price,
                        status,
                        buffer_after
                    )
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                    RETURNING *`,
                    [
                        customerId,
                        serviceId,
                        staffId,
                        locationId,
                        normalizedStartTime,
                        endTime,
                        price,
                        status,
                        bufferAfter
                    ]
                );

                // 11. Commit transaction
                await client.query("COMMIT");

                return {
                    data: result.rows[0]
                };

            } catch (error) {
                // Roll back the failed transaction
                await client.query("ROLLBACK");

                // PostgreSQL exclusion constraint violation
                if (error.code === "23P01") {
                    return {
                        error: "This staff member already has a booking during the selected time",
                        statusCode: 409
                    };
                }

                // Deadlock detected
                if (error.code === "40P01") {
                    if (attempt < MAX_ATTEMPTS) {
                        console.log(
                            `Deadlock detected. Retrying booking transaction (${attempt + 1}/${MAX_ATTEMPTS})...`
                        );

                        // Small delay before retrying
                        await new Promise(resolve =>
                            setTimeout(resolve, 100 * attempt)
                        );

                        continue;
                    }

                    return {
                        error: "Booking could not be processed due to concurrent activity. Please try again.",
                        statusCode: 503
                    };
                }

                throw error;
            }
        }

    } finally {
        // 12. Release connection
        client.release();
    }
}

// ==========================================
// GET ALL BOOKINGS
// ==========================================

async function getAllBookings() {
    const result = await pool.query(
        `SELECT
            b.id,
            b.start_time,
            b.end_time,
            b.buffer_after,
            b.price,
            b.status,
            b.created_at,
            c.name AS customer_name,
            s.name AS service_name,
            st.name AS staff_name,
            l.name AS location_name
         FROM bookings b
         INNER JOIN customers c ON b.customer_id = c.id
         INNER JOIN services s ON b.service_id = s.id
         INNER JOIN staff st ON b.staff_id = st.id
         INNER JOIN locations l ON b.location_id = l.id
         ORDER BY b.created_at DESC`
    );

    return result.rows;
}

// ==========================================
// GET BOOKING BY ID
// ==========================================

async function getBookingById(bookingId) {
    const result = await pool.query(
        `SELECT
            b.id,
            b.start_time,
            b.end_time,
            b.buffer_after,
            b.price,
            b.status,
            b.created_at,
            c.name AS customer_name,
            s.name AS service_name,
            st.name AS staff_name,
            l.name AS location_name
         FROM bookings b
         INNER JOIN customers c ON b.customer_id = c.id
         INNER JOIN services s ON b.service_id = s.id
         INNER JOIN staff st ON b.staff_id = st.id
         INNER JOIN locations l ON b.location_id = l.id
         WHERE b.id = $1`,
        [bookingId]
    );

    return result.rows[0] || null;
}

// ==========================================
// GET BOOKING FOR UPDATE
// ==========================================

async function getBookingForUpdate(bookingId, client) {
    const result = await client.query(
        `SELECT *
         FROM bookings
         WHERE id = $1`,
        [bookingId]
    );

    return result.rows[0] || null;
}
// ==========================================
// UPDATE BOOKING
// ==========================================

async function updateBooking(bookingId, data) {
    const client = await pool.connect();

    try {
        // 1. Start transaction
        await client.query("BEGIN");

        // 2. Fetch existing booking
        const existingBooking = await getBookingForUpdate(
            bookingId,
            client
        );

        if (!existingBooking) {
            await client.query("ROLLBACK");

            return {
                error: "Booking not found",
                statusCode: 404
            };
        }

        // 3. Prevent editing terminal bookings
        if (
            existingBooking.status === "cancelled" ||
            existingBooking.status === "completed"
        ) {
            await client.query("ROLLBACK");

            return {
                error: `Cannot edit a ${existingBooking.status} booking`,
                statusCode: 409
            };
        }

        // 4. Check whether supported fields were supplied
        const allowedFields = [
            "customerId",
            "serviceId",
            "staffId",
            "locationId",
            "startTime",
            "status"
        ];

        const hasUpdates = allowedFields.some(
            field => data[field] !== undefined
        );

        if (!hasUpdates) {
            await client.query("ROLLBACK");

            return {
                error: "No valid fields provided for update",
                statusCode: 400
            };
        }

        // 5. Merge existing data with PATCH fields
        const updatedBooking = {
            customerId: data.customerId !== undefined
                ? data.customerId
                : existingBooking.customer_id,

            serviceId: data.serviceId !== undefined
                ? data.serviceId
                : existingBooking.service_id,

            staffId: data.staffId !== undefined
                ? data.staffId
                : existingBooking.staff_id,

            locationId: data.locationId !== undefined
                ? data.locationId
                : existingBooking.location_id,

            startTime: data.startTime !== undefined
                ? data.startTime
                : existingBooking.start_time,

            status: data.status !== undefined
                ? data.status
                : existingBooking.status
        };

        // 6. Validate identifiers
        const uuidRegex =
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

        const identifiers = [
            updatedBooking.customerId,
            updatedBooking.serviceId,
            updatedBooking.staffId,
            updatedBooking.locationId
        ];

        if (
            !identifiers.every(
                id => typeof id === "string" &&
                    uuidRegex.test(id)
            )
        ) {
            await client.query("ROLLBACK");

            return {
                error: "Invalid customer, service, staff or location ID",
                statusCode: 400
            };
        }

        // Normalize UUIDs
        updatedBooking.customerId =
            updatedBooking.customerId.toLowerCase();

        updatedBooking.serviceId =
            updatedBooking.serviceId.toLowerCase();

        updatedBooking.staffId =
            updatedBooking.staffId.toLowerCase();

        updatedBooking.locationId =
            updatedBooking.locationId.toLowerCase();

        
        // Protect both original and destination location schedules
        await lockLocationSchedules(
            [
                existingBooking.location_id,
                updatedBooking.locationId
            ],
            client
        );

        // 7. Validate booking start time
        if (data.startTime !== undefined) {
            const timestampRegex =
                /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

            if (
                typeof data.startTime !== "string" ||
                !timestampRegex.test(data.startTime)
            ) {
                await client.query("ROLLBACK");

                return {
                    error: "Provide a valid ISO start timestamp with an explicit timezone",
                    statusCode: 400
                };
            }

            const datePart = data.startTime.slice(0, 10);

            const calendarDate = new Date(
                `${datePart}T00:00:00.000Z`
            );

            if (
                Number.isNaN(calendarDate.getTime()) ||
                calendarDate.toISOString().slice(0, 10) !== datePart
            ) {
                await client.query("ROLLBACK");

                return {
                    error: "Invalid calendar date",
                    statusCode: 400
                };
            }
        }

        const start = new Date(updatedBooking.startTime);

        if (Number.isNaN(start.getTime())) {
            await client.query("ROLLBACK");

            return {
                error: "Invalid booking start time",
                statusCode: 400
            };
        }

        updatedBooking.startTime = start.toISOString();

        // 8. Validate booking status
        const validStatuses = [
            "pending",
            "confirmed",
            "cancelled",
            "completed"
        ];

        if (!validStatuses.includes(updatedBooking.status)) {
            await client.query("ROLLBACK");

            return {
                error: "Invalid booking status",
                statusCode: 400
            };
        }

        // Validate status transition
        if (
            updatedBooking.status !== existingBooking.status &&
            !ALLOWED_STATUS_TRANSITIONS[existingBooking.status].includes(
                updatedBooking.status
            )
        ) {
            await client.query("ROLLBACK");

            return {
                error: `Cannot change booking status from ${existingBooking.status} to ${updatedBooking.status}`,
                statusCode: 409
            };
        }

        // Handle cancellation and completion independently
        if (
            updatedBooking.status === "cancelled" ||
            updatedBooking.status === "completed"
        ) {
            const hasDetailChanges =
                updatedBooking.customerId !== existingBooking.customer_id ||
                updatedBooking.serviceId !== existingBooking.service_id ||
                updatedBooking.staffId !== existingBooking.staff_id ||
                updatedBooking.locationId !== existingBooking.location_id ||
                start.getTime() !==
                    new Date(existingBooking.start_time).getTime();

            if (hasDetailChanges) {
                await client.query("ROLLBACK");

                return {
                    error: "Cannot modify booking details while cancelling or completing a booking",
                    statusCode: 400
                };
            }

            // Prevent premature booking completion
            if (
                updatedBooking.status === "completed" &&
                new Date(existingBooking.end_time).getTime() > Date.now()
            ) {
                await client.query("ROLLBACK");

                return {
                    error: "Booking cannot be completed before its scheduled end time",
                    statusCode: 409
                };
            }

            const result = await client.query(
                `UPDATE bookings
                SET status = $1
                WHERE id = $2
                RETURNING *`,
                [
                    updatedBooking.status,
                    bookingId
                ]
            );

            await client.query("COMMIT");

            return {
                data: result.rows[0]
            };
        }

        // Prevent confirmation of past bookings
        if (
            existingBooking.status === "pending" &&
            updatedBooking.status === "confirmed" &&
            start.getTime() <= Date.now()
        ) {
            await client.query("ROLLBACK");

            return {
                error: "Cannot confirm a booking whose scheduled time has already passed",
                statusCode: 409
            };
        }

        // 9. Validate customer
        const customer = await client.query(
            "SELECT id FROM customers WHERE id = $1",
            [updatedBooking.customerId]
        );

        if (customer.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Customer not found",
                statusCode: 404
            };
        }

        // 10. Validate staff
        const staff = await client.query(
            "SELECT id, location_id FROM staff WHERE id = $1",
            [updatedBooking.staffId]
        );

        if (staff.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Staff not found",
                statusCode: 404
            };
        }

        // 11. Validate location
        const location = await client.query(
            "SELECT id FROM locations WHERE id = $1",
            [updatedBooking.locationId]
        );

        if (location.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Location not found",
                statusCode: 404
            };
        }

        // 12. Retrieve service configuration
        const service = await client.query(
            `SELECT
                id,
                duration,
                price,
                buffer_after
             FROM services
             WHERE id = $1`,
            [updatedBooking.serviceId]
        );

        if (service.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Service not found",
                statusCode: 404
            };
        }

        // 13. Detect actual booking changes
        const serviceChanged =
            service.rows[0].id !== existingBooking.service_id;

        const staffChanged =
            updatedBooking.staffId !== existingBooking.staff_id;

        const locationChanged =
            updatedBooking.locationId !== existingBooking.location_id;

        const startTimeChanged =
            start.getTime() !==
            new Date(existingBooking.start_time).getTime();

        const isBeingConfirmed =
            existingBooking.status === "pending" &&
            updatedBooking.status === "confirmed";

        const isSchedulingChanged =
            serviceChanged ||
            staffChanged ||
            locationChanged ||
            startTimeChanged;

        // 15. Prevent rescheduling into the past
        if (
            isSchedulingChanged &&
            start.getTime() <= Date.now()
        ) {
            await client.query("ROLLBACK");

            return {
                error: "Cannot reschedule a booking to a past time",
                statusCode: 400
            };
        }

        // 16. Calculate original appointment duration
        const existingDuration = (
            new Date(existingBooking.end_time).getTime() -
            new Date(existingBooking.start_time).getTime()
        ) / 60000;

        // Preserve original duration unless service changes
        const duration = serviceChanged
            ? service.rows[0].duration
            : existingDuration;

        // Preserve original price unless service changes
        const price = serviceChanged
            ? service.rows[0].price
            : existingBooking.price;

        // Preserve original buffer unless service changes
        const bufferAfter = serviceChanged
            ? service.rows[0].buffer_after
            : existingBooking.buffer_after;

        // 17. Validate scheduling configuration
        if (
            !Number.isInteger(duration) ||
            duration <= 0 ||
            !Number.isInteger(bufferAfter) ||
            bufferAfter < 0 ||
            duration + bufferAfter > 1440
        ) {
            await client.query("ROLLBACK");

            return {
                error: "Invalid booking scheduling configuration",
                statusCode: 500
            };
        }

        // 18. Validate trusted price
        const numericPrice = Number(price);

        if (
            price === null ||
            price === undefined ||
            price === "" ||
            !Number.isFinite(numericPrice) ||
            numericPrice < 0 ||
            numericPrice > 99999999.99
        ) {
            await client.query("ROLLBACK");

            return {
                error: "Invalid booking price configuration",
                statusCode: 500
            };
        }

        // 19. Calculate appointment end time
        updatedBooking.endTime = new Date(
            start.getTime() + duration * 60000
        ).toISOString();

        // 20. Verify staff belongs to selected location
        if (
            staff.rows[0].location_id !==
            updatedBooking.locationId
        ) {
            await client.query("ROLLBACK");

            return {
                error: "Staff does not belong to this location",
                statusCode: 400
            };
        }

        // 21. Verify staff provides selected service
        const staffService = await client.query(
            `SELECT 1
             FROM staff_services
             WHERE staff_id = $1 AND service_id = $2`,
            [
                updatedBooking.staffId,
                updatedBooking.serviceId
            ]
        );

        if (staffService.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Staff is not assigned to this service",
                statusCode: 400
            };
        }

        // 22. Verify location offers selected service
        const locationService = await client.query(
            `SELECT 1
             FROM location_services
             WHERE location_id = $1 AND service_id = $2`,
            [
                updatedBooking.locationId,
                updatedBooking.serviceId
            ]
        );

        if (locationService.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Service is not available at this location",
                statusCode: 400
            };
        }

        // 23. Conditionally validate effective staff availability
        if (isSchedulingChanged || isBeingConfirmed) {
            const scheduleValidation = await validateBookingSchedule(
                updatedBooking.staffId,
                updatedBooking.startTime,
                updatedBooking.endTime,
                bufferAfter,
                client
            );

            if (scheduleValidation.error) {
                await client.query("ROLLBACK");

                return scheduleValidation;
            }
        }

        // 24. Check booking conflicts including buffers
        if (
            updatedBooking.status === "confirmed" ||
            updatedBooking.status === "completed"
        ) {
            const conflict = await client.query(
                `SELECT id
                 FROM bookings
                 WHERE staff_id = $1
                   AND status IN ('confirmed', 'completed')
                   AND id <> $2
                   AND start_time < (
                       $4::timestamptz +
                       ($5::integer * INTERVAL '1 minute')
                   )
                   AND occupied_until > $3::timestamptz
                 LIMIT 1`,
                [
                    updatedBooking.staffId,
                    bookingId,
                    updatedBooking.startTime,
                    updatedBooking.endTime,
                    bufferAfter
                ]
            );

            if (conflict.rows.length > 0) {
                await client.query("ROLLBACK");

                return {
                    error: "Staff is unavailable during the selected time or required buffer period",
                    statusCode: 409
                };
            }
        }

        // 25. Update booking
        const result = await client.query(
            `UPDATE bookings
             SET
                 customer_id = $1,
                 service_id = $2,
                 staff_id = $3,
                 location_id = $4,
                 start_time = $5,
                 end_time = $6,
                 price = $7,
                 status = $8,
                 buffer_after = $9
             WHERE id = $10
             RETURNING *`,
            [
                updatedBooking.customerId,
                updatedBooking.serviceId,
                updatedBooking.staffId,
                updatedBooking.locationId,
                updatedBooking.startTime,
                updatedBooking.endTime,
                price,
                updatedBooking.status,
                bufferAfter,
                bookingId
            ]
        );

        // 26. Commit transaction
        await client.query("COMMIT");

        return {
            data: result.rows[0]
        };

    } catch (error) {
    await client.query("ROLLBACK");

    // PostgreSQL exclusion constraint violation
    if (error.code === "23P01") {
        return {
            error: "Staff already has a booking during this time",
            statusCode: 409
        };
    }

    // PostgreSQL deadlock detected
    if (error.code === "40P01") {
        return {
            error: "Booking could not be updated due to concurrent activity. Please try again.",
            statusCode: 503
        };
    }

    throw error;

} finally {
    client.release();
}

}

// ==========================================
// DELETE BOOKING
// ==========================================

async function deleteBooking(bookingId) {
    const result = await pool.query(
        `DELETE FROM bookings
         WHERE id = $1
         RETURNING *`,
        [bookingId]
    );

    return result.rows[0] || null;
}

// ==========================================
// EXPORTS
// ==========================================

export {
    createBooking,
    getAllBookings,
    getBookingById,
    updateBooking,
    deleteBooking,
    getOccupiedBookings
};