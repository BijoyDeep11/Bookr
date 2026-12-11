import pool from "../db/pool.js";
import { getStaffExceptions } from "./staffExceptions.service.js";

const getStaffAvailability = async (
    staffId,
    date,
    db = pool
) => {
    // Step 1: Find the staff member and their location
    const staffQuery = `
        SELECT
            id,
            location_id
        FROM staff
        WHERE id = $1;
    `;

    const staffResult = await db.query(
        staffQuery,
        [staffId]
    );

    if (staffResult.rows.length === 0) {
        return null;
    }

    const staff = staffResult.rows[0];

    // Step 2: Retrieve date-specific exceptions
    const exceptions = await getStaffExceptions(
        staffId,
        date,
        db
    );

    // Step 3: Retrieve location business hours
    const businessHoursQuery = `
        SELECT
            day_of_week,
            is_24_hours,
            open_time AS start_time,
            close_time AS end_time
        FROM location_business_hours
        WHERE location_id = $1
        AND day_of_week = EXTRACT(DOW FROM $2::date)::SMALLINT
        ORDER BY open_time NULLS FIRST;
    `;

    const businessHoursResult = await db.query(
        businessHoursQuery,
        [staff.location_id, date]
    );

    const locationIntervals = businessHoursResult.rows;

    // Step 4: Check whether the staff member has
    // any recurring availability rules configured
    const rulesExistQuery = `
        SELECT EXISTS (
            SELECT 1
            FROM staff_availability_rules
            WHERE staff_id = $1
        ) AS has_rules;
    `;

    const rulesExistResult = await db.query(
        rulesExistQuery,
        [staffId]
    );

    const hasRules = rulesExistResult.rows[0].has_rules;

    // Step 5: Determine the normal staff schedule
    if (hasRules) {
        const staffRulesQuery = `
            SELECT
                day_of_week,
                start_time,
                end_time
            FROM staff_availability_rules
            WHERE staff_id = $1
            AND day_of_week = EXTRACT(DOW FROM $2::date)::SMALLINT
            ORDER BY start_time;
        `;

        const staffRulesResult = await db.query(
            staffRulesQuery,
            [staffId, date]
        );

        return {
            staffId,
            locationId: staff.location_id,
            availabilitySource: "staff",
            intervals: staffRulesResult.rows,
            locationIntervals,
            exceptions
        };
    }

    // Step 6: If no individual schedule exists,
    // inherit the location's business hours
    return {
        staffId,
        locationId: staff.location_id,
        availabilitySource: "location",
        intervals: locationIntervals,
        locationIntervals,
        exceptions
    };
};

export {
    getStaffAvailability
};