import pool from "../db/pool.js";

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

export {
    getStaffExceptions
};