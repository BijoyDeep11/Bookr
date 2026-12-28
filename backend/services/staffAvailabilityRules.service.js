import pool from "../db/pool.js";

import {
    lockLocationSchedule
} from "../utils/locking.utils.js";

import {
    validateStaffAvailabilityRules
} from "../utils/scheduleValidation.utils.js";

import {
    validateExistingBookings
} from "./scheduleProtection.service.js";

const getWeeklyStaffRules = async (
    staffId,
    db = pool
) => {
    const query = `
        SELECT
            id,
            staff_id,
            day_of_week,
            start_time,
            end_time
        FROM staff_availability_rules
        WHERE staff_id = $1
        ORDER BY day_of_week, start_time;
    `;

    const result = await db.query(query, [staffId]);

    return result.rows;
};

const replaceStaffAvailabilityRules = async (
    staffId,
    locationId,
    rules
) => {
    // 1. Validate submitted rules
    const validation =
        validateStaffAvailabilityRules(rules);

    if (validation.error) {
        return {
            error: validation.error,
            statusCode: 400
        };
    }

    const client = await pool.connect();

    try {
        // 2. Begin transaction
        await client.query("BEGIN");

        // 3. Acquire location schedule lock
        await lockLocationSchedule(locationId, client);

        // 4. Verify staff exists at the location
        const staff = await client.query(
            `SELECT id, location_id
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

        // 5. Remove existing recurring rules
        await client.query(
            `DELETE FROM staff_availability_rules
             WHERE staff_id = $1`,
            [staffId]
        );

        // 6. Insert replacement rules
        const insertedRules = [];

        for (const rule of rules) {
            const result = await client.query(
                `INSERT INTO staff_availability_rules (
                    staff_id,
                    day_of_week,
                    start_time,
                    end_time
                )
                VALUES ($1, $2, $3, $4)
                RETURNING *`,
                [
                    staffId,
                    rule.day_of_week,
                    rule.start_time,
                    rule.end_time
                ]
            );

            insertedRules.push(result.rows[0]);
        }

        // 7. Protect existing confirmed bookings
        const bookingValidation =
            await validateExistingBookings(
                locationId,
                client
            );

        if (bookingValidation.error) {
            await client.query("ROLLBACK");

            return bookingValidation;
        }

        // 8. Commit transaction
        await client.query("COMMIT");

        return {
            data: {
                staffId,
                locationId,
                availabilitySource:
                    insertedRules.length > 0
                        ? "staff"
                        : "location",
                rules: insertedRules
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
    getWeeklyStaffRules,
    replaceStaffAvailabilityRules
};