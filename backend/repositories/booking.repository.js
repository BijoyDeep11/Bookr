import pool from "../db/pool.js";

const getOccupiedBookings = async (
    staffId,
    windowStart,
    windowEnd,
    db = pool
) => {
    const query = `
        SELECT
            id,
            service_id,
            start_time,
            end_time,
            buffer_after,
            occupied_until,
            status
        FROM bookings
        WHERE staff_id = $1
        AND status IN ('confirmed', 'completed')
        AND start_time < $3::timestamptz
        AND occupied_until > $2::timestamptz
        ORDER BY start_time;
    `;

    const result = await db.query(query, [
        staffId,
        windowStart,
        windowEnd
    ]);

    return result.rows;
};

const getActiveConfirmedBookingsByLocation = async (
    locationId,
    db = pool
) => {
    const query = `
        SELECT
            id,
            staff_id,
            service_id,
            location_id,
            start_time,
            end_time,
            buffer_after,
            occupied_until
        FROM bookings
        WHERE location_id = $1
        AND status = 'confirmed'
        AND occupied_until > NOW()
        ORDER BY start_time;
    `;

    const result = await db.query(
        query,
        [locationId]
    );

    return result.rows;
};

export { getOccupiedBookings, getActiveConfirmedBookingsByLocation };