import pool from "../db/pool.js";

import {
    lockLocationSchedule
} from "../utils/locking.utils.js";

import {
    validateStaffException
} from "../utils/scheduleValidation.utils.js";

import {
    validateExistingBookings
} from "./scheduleProtection.service.js";

const getStaffExceptions = async (
    staffId,
    date,
    db = pool
) => {
    const query = `
        SELECT
            id,
            exception_type,
            start_time,
            end_time,
            reason
        FROM staff_schedule_exceptions
        WHERE staff_id = $1
        AND exception_date = $2::date
        ORDER BY start_time NULLS FIRST;
    `;

    const values = [staffId, date];

    const result = await db.query(query, values);

    return result.rows;
};

const getStaffExceptionsByRange = async (
    staffId,
    startDate,
    endDate,
    db = pool
) => {
    const query = `
        SELECT
            id,
            staff_id,
            exception_date,
            exception_type,
            start_time,
            end_time,
            reason,
            created_at
        FROM staff_schedule_exceptions
        WHERE staff_id = $1
        AND exception_date BETWEEN $2::date AND $3::date
        ORDER BY exception_date, start_time NULLS FIRST;
    `;

    const result = await db.query(
        query,
        [staffId, startDate, endDate]
    );

    return result.rows;
};

const createStaffException = async (
    staffId,
    locationId,
    exception
) => {
    // 1. Validate exception
    const validation = validateStaffException(exception);

    if (validation.error) {
        return {
            error: validation.error,
            statusCode: 400
        };
    }

    const {
        exception_date,
        exception_type,
        start_time = null,
        end_time = null,
        reason = null
    } = exception;

    const client = await pool.connect();

    try {
        // 2. Begin transaction
        await client.query("BEGIN");

        // 3. Acquire location schedule lock
        await lockLocationSchedule(locationId, client);

        // 4. Verify staff-location relationship
        const staff = await client.query(
            `SELECT id
             FROM staff
             WHERE id = $1
             AND location_id = $2`,
            [staffId, locationId]
        );

        if (staff.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Staff member not found at this location",
                statusCode: 404
            };
        }

        // 5. Insert exception
        const result = await client.query(
            `INSERT INTO staff_schedule_exceptions (
                staff_id,
                exception_date,
                exception_type,
                start_time,
                end_time,
                reason
            )
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING *`,
            [
                staffId,
                exception_date,
                exception_type,
                start_time,
                end_time,
                reason
            ]
        );

        // 6. Protect existing confirmed bookings
        const bookingValidation =
            await validateExistingBookings(
                locationId,
                client
            );

        if (bookingValidation.error) {
            await client.query("ROLLBACK");

            return bookingValidation;
        }

        // 7. Commit exception
        await client.query("COMMIT");

        return {
            data: result.rows[0]
        };

    } catch (error) {
        await client.query("ROLLBACK");

        if (error.code === "40P01") {
            return {
                error: "Concurrent schedule modification. Please try again.",
                statusCode: 503
            };
        }

        throw error;

    } finally {
        client.release();
    }
};

const updateStaffException = async (
    staffId,
    locationId,
    exceptionId,
    updates
) => {
    // 1. Validate update fields
    const allowedFields = [
        "exception_date",
        "exception_type",
        "start_time",
        "end_time",
        "reason"
    ];

    if (
        !updates ||
        typeof updates !== "object" ||
        Array.isArray(updates) ||
        Object.keys(updates).length === 0
    ) {
        return {
            error: "Invalid exception updates",
            statusCode: 400
        };
    }

    if (
        Object.keys(updates).some(
            field => !allowedFields.includes(field)
        )
    ) {
        return {
            error: "Invalid update fields",
            statusCode: 400
        };
    }

    const client = await pool.connect();

    try {
        // 2. Begin transaction
        await client.query("BEGIN");

        // 3. Acquire location schedule lock
        await lockLocationSchedule(locationId, client);

        // 4. Retrieve existing exception
        const existingResult = await client.query(
            `SELECT
                e.id,
                e.staff_id,
                e.exception_date::text AS exception_date,
                e.exception_type,
                e.start_time,
                e.end_time,
                e.reason
             FROM staff_schedule_exceptions e
             JOIN staff s ON s.id = e.staff_id
             WHERE e.id = $1
             AND e.staff_id = $2
             AND s.location_id = $3
             FOR UPDATE OF e`,
            [exceptionId, staffId, locationId]
        );

        if (existingResult.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Staff exception not found at this location",
                statusCode: 404
            };
        }

        const existingException = existingResult.rows[0];

        // 5. Merge existing and updated fields
        const updatedException = {
            ...existingException,
            ...updates
        };

        // 6. Validate complete exception
        const validation =
            validateStaffException(updatedException);

        if (validation.error) {
            await client.query("ROLLBACK");

            return {
                error: validation.error,
                statusCode: 400
            };
        }

        // 7. Update exception
        const result = await client.query(
            `UPDATE staff_schedule_exceptions
             SET
                exception_date = $1,
                exception_type = $2,
                start_time = $3,
                end_time = $4,
                reason = $5
             WHERE id = $6
             AND staff_id = $7
             RETURNING *`,
            [
                updatedException.exception_date,
                updatedException.exception_type,
                updatedException.start_time,
                updatedException.end_time,
                updatedException.reason,
                exceptionId,
                staffId
            ]
        );

        // 8. Protect existing confirmed bookings
        const bookingValidation =
            await validateExistingBookings(
                locationId,
                client
            );

        if (bookingValidation.error) {
            await client.query("ROLLBACK");

            return bookingValidation;
        }

        // 9. Commit changes
        await client.query("COMMIT");

        return {
            data: result.rows[0]
        };

    } catch (error) {
        await client.query("ROLLBACK");

        if (error.code === "40P01") {
            return {
                error: "Concurrent schedule modification. Please try again.",
                statusCode: 503
            };
        }

        throw error;

    } finally {
        client.release();
    }
};

const deleteStaffException = async (
    staffId,
    locationId,
    exceptionId
) => {
    const client = await pool.connect();

    try {
        // 1. Begin transaction
        await client.query("BEGIN");

        // 2. Acquire location schedule lock
        await lockLocationSchedule(locationId, client);

        // 3. Delete exception with ownership scope
        const result = await client.query(
            `DELETE FROM staff_schedule_exceptions e
             USING staff s
             WHERE e.id = $1
             AND e.staff_id = $2
             AND e.staff_id = s.id
             AND s.location_id = $3
             RETURNING e.*`,
            [exceptionId, staffId, locationId]
        );

        if (result.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Staff exception not found at this location",
                statusCode: 404
            };
        }

        // 4. Protect existing confirmed bookings
        const bookingValidation =
            await validateExistingBookings(
                locationId,
                client
            );

        if (bookingValidation.error) {
            await client.query("ROLLBACK");

            return bookingValidation;
        }

        // 5. Commit deletion
        await client.query("COMMIT");

        return {
            data: {
                message: "Staff exception deleted successfully",
                exceptionId
            }
        };

    } catch (error) {
        await client.query("ROLLBACK");

        if (error.code === "40P01") {
            return {
                error: "Concurrent schedule modification. Please try again.",
                statusCode: 503
            };
        }

        throw error;

    } finally {
        client.release();
    }
};

export {
    getStaffExceptions,
    getStaffExceptionsByRange,
    createStaffException,
    updateStaffException,
    deleteStaffException
};