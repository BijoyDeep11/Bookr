import pool from "../db/pool.js";

import {
    lockLocationSchedule
} from "../utils/locking.utils.js";

import {
    validateBusinessHours,
    validateWeeklyBusinessHours
} from "../utils/scheduleValidation.utils.js";

import {
    validateExistingBookings
} from "./scheduleProtection.service.js";

const getBusinessHours = async (locationId, date) => {
    const query = `
        SELECT
            day_of_week,
            is_24_hours,
            open_time,
            close_time
        FROM location_business_hours
        WHERE location_id = $1
        AND day_of_week = EXTRACT(DOW FROM $2::date)::SMALLINT
        ORDER BY open_time NULLS FIRST;
    `;

    const values = [locationId, date];

    const result = await pool.query(query, values);

    return result.rows;
};


const getWeeklyBusinessHours = async (locationId, db = pool) => {
    const query = `
        SELECT
            id,
            day_of_week,
            is_24_hours,
            open_time,
            close_time
        FROM location_business_hours
        WHERE location_id = $1
        ORDER BY day_of_week, open_time NULLS FIRST;
    `;

    const result = await db.query(query, [locationId]);

    return result.rows;
};

const replaceBusinessHours = async (
    locationId,
    dayOfWeek,
    intervals
) => {
    // 1. Validate weekday
    if (
        !Number.isInteger(dayOfWeek) ||
        dayOfWeek < 0 ||
        dayOfWeek > 6
    ) {
        return {
            error: "Invalid day of week",
            statusCode: 400
        };
    }

    // 2. Validate submitted intervals
    const validation = validateBusinessHours(intervals);

    if (validation.error) {
        return {
            error: validation.error,
            statusCode: 400
        };
    }

    const client = await pool.connect();

    try {
        // 3. Begin transaction
        await client.query("BEGIN");

        // 4. Acquire location schedule lock
        await lockLocationSchedule(locationId, client);

        // 5. Verify location exists
        const location = await client.query(
            `SELECT id
             FROM locations
             WHERE id = $1`,
            [locationId]
        );

        if (location.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Location not found",
                statusCode: 404
            };
        }

        // 6. Fetch existing weekly schedule
        const existingHours =
            await getWeeklyBusinessHours(
                locationId,
                client
            );

        // 7. Construct proposed weekly schedule
        const proposedHours = [
            ...existingHours.filter(
                interval =>
                    interval.day_of_week !== dayOfWeek
            ),

            ...intervals.map(interval => ({
                day_of_week: dayOfWeek,
                is_24_hours: interval.is_24_hours,
                open_time: interval.open_time ?? null,
                close_time: interval.close_time ?? null
            }))
        ];

        // 8. Validate complete weekly schedule
        const weeklyValidation =
            validateWeeklyBusinessHours(proposedHours);

        if (weeklyValidation.error) {
            await client.query("ROLLBACK");

            return {
                error: weeklyValidation.error,
                statusCode: 400
            };
        }

        // 9. Remove existing hours for the weekday
        await client.query(
            `DELETE FROM location_business_hours
             WHERE location_id = $1
             AND day_of_week = $2`,
            [locationId, dayOfWeek]
        );

        // 10. Insert replacement intervals
        const insertedIntervals = [];

        for (const interval of intervals) {
            const result = await client.query(
                `INSERT INTO location_business_hours (
                    location_id,
                    day_of_week,
                    is_24_hours,
                    open_time,
                    close_time
                )
                VALUES ($1, $2, $3, $4, $5)
                RETURNING *`,
                [
                    locationId,
                    dayOfWeek,
                    interval.is_24_hours,
                    interval.open_time ?? null,
                    interval.close_time ?? null
                ]
            );

            insertedIntervals.push(result.rows[0]);
        }

        // Validate existing bookings against the proposed schedule
        const bookingValidation = await validateExistingBookings(
            locationId,
            client
        );

if (bookingValidation.error) {
    await client.query("ROLLBACK");

    return bookingValidation;
}
        // 11. Commit transaction
        await client.query("COMMIT");

        return {
            data: {
                locationId,
                dayOfWeek,
                intervals: insertedIntervals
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
    getBusinessHours,
    getWeeklyBusinessHours,
    replaceBusinessHours
};