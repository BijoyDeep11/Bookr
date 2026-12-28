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

const getActiveBookingsByStaffService = async (
    staffId,
    serviceId,
    db = pool
) => {
    const query = `
        SELECT
            id,
            customer_id,
            staff_id,
            service_id,
            location_id,
            start_time,
            end_time,
            occupied_until,
            status
        FROM bookings
        WHERE staff_id = $1
        AND service_id = $2
        AND status = 'confirmed'
        AND end_time > NOW()
        ORDER BY start_time;
    `;

    const result = await db.query(
        query,
        [staffId, serviceId]
    );

    return result.rows;
};

const getActiveBookingsByLocationService = async (
    locationId,
    serviceId,
    db = pool
) => {
    const query = `
        SELECT
            id,
            customer_id,
            staff_id,
            service_id,
            location_id,
            start_time,
            end_time,
            occupied_until,
            status
        FROM bookings
        WHERE location_id = $1
        AND service_id = $2
        AND status = 'confirmed'
        AND end_time > NOW()
        ORDER BY start_time;
    `;

    const result = await db.query(
        query,
        [locationId, serviceId]
    );

    return result.rows;
};

const getActiveBookingsByStaff = async (
    staffId,
    db = pool
) => {
    const query = `
        SELECT
            id,
            customer_id,
            staff_id,
            service_id,
            location_id,
            start_time,
            end_time,
            occupied_until,
            status
        FROM bookings
        WHERE staff_id = $1
        AND status IN ('confirmed', 'completed')
        AND occupied_until > NOW()
        ORDER BY start_time;
    `;

    const result = await db.query(
        query,
        [staffId]
    );

    return result.rows;
};

const hasServiceBookingHistory = async (
    serviceId,
    db = pool
) => {
    const result = await db.query(
        `SELECT EXISTS (
            SELECT 1
            FROM bookings
            WHERE service_id = $1
        ) AS has_bookings;`,
        [serviceId]
    );

    return result.rows[0].has_bookings;
};

const hasLocationBookingHistory = async (
    locationId,
    db = pool
) => {
    const result = await db.query(
        `SELECT EXISTS (
            SELECT 1
            FROM bookings
            WHERE location_id = $1
        ) AS has_bookings;`,
        [locationId]
    );

    return result.rows[0].has_bookings;
};

const hasCustomerBookingHistory = async (
    customerId,
    db = pool
) => {
    const result = await db.query(
        `SELECT EXISTS (
            SELECT 1
            FROM bookings
            WHERE customer_id = $1
        ) AS has_bookings;`,
        [customerId]
    );

    return result.rows[0].has_bookings;
};

export {
    getOccupiedBookings,
    getActiveConfirmedBookingsByLocation,
    getActiveBookingsByStaffService,
    getActiveBookingsByLocationService,
    getActiveBookingsByStaff,
    hasStaffBookingHistory,
    hasServiceBookingHistory,
    hasLocationBookingHistory,
    hasCustomerBookingHistory
};

