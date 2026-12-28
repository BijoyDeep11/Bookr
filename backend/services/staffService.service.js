import pool from "../db/pool.js";

import {
    lockLocationSchedule,
    lockLocationSchedules
} from "../utils/locking.utils.js";

import {
    getActiveBookingsByStaffService
} from "../repositories/booking.repository.js";


// Internal helper: retrieve staff location

async function getStaffLocation(staffId, db = pool) {
    const result = await db.query(
        `SELECT location_id
         FROM staff
         WHERE id = $1`,
        [staffId]
    );

    return result.rows[0]?.location_id ?? null;
}


// 1. Assign service to staff

async function assignServiceToStaff(staffId, serviceId) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const locationId = await getStaffLocation(
            staffId,
            client
        );

        if (!locationId) {
            await client.query("ROLLBACK");

            return {
                error: "Staff member not found",
                statusCode: 404
            };
        }

        await lockLocationSchedule(locationId, client);

        // Recheck location after acquiring the lock
        const currentLocationId = await getStaffLocation(
            staffId,
            client
        );

        if (currentLocationId !== locationId) {
            await client.query("ROLLBACK");

            return {
                error: "Staff location changed. Please try again.",
                statusCode: 409
            };
        }

        const result = await client.query(
            `INSERT INTO staff_services (staff_id, service_id)
             SELECT staff.id, services.id
             FROM staff
             JOIN locations
                ON locations.id = staff.location_id
             JOIN services
                ON services.organization_id = locations.organization_id
             WHERE staff.id = $1
               AND services.id = $2
             RETURNING *;`,
            [staffId, serviceId]
        );

        if (result.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Invalid staff-service relationship",
                statusCode: 404
            };
        }

        await client.query("COMMIT");

        return {
            data: result.rows[0]
        };

    } catch (error) {
        await client.query("ROLLBACK");

        if (error.code === "23505") {
            return {
                error: "Service is already assigned to this staff member",
                statusCode: 409
            };
        }

        if (error.code === "40P01") {
            return {
                error: "Concurrent modification. Please try again.",
                statusCode: 503
            };
        }

        throw error;

    } finally {
        client.release();
    }
}


// 2. Retrieve services by staff

async function getServicesByStaff(staffId) {
    const result = await pool.query(
        `SELECT services.*
         FROM staff_services
         JOIN services
            ON services.id = staff_services.service_id
         WHERE staff_services.staff_id = $1
         ORDER BY services.name ASC;`,
        [staffId]
    );

    return result.rows;
}


// 3. Retrieve staff by service

async function getStaffByService(serviceId) {
    const result = await pool.query(
        `SELECT staff.*
         FROM staff_services
         JOIN staff
            ON staff.id = staff_services.staff_id
         WHERE staff_services.service_id = $1
         ORDER BY staff.name ASC;`,
        [serviceId]
    );

    return result.rows;
}


// 4. Update staff-service assignment

async function updateStaffService(
    oldStaffId,
    oldServiceId,
    newStaffId,
    newServiceId
) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const oldLocationId = await getStaffLocation(
            oldStaffId,
            client
        );

        const newLocationId = await getStaffLocation(
            newStaffId,
            client
        );

        if (!oldLocationId || !newLocationId) {
            await client.query("ROLLBACK");

            return {
                error: "Staff member not found",
                statusCode: 404
            };
        }

        // Lock both locations in a consistent order
        await lockLocationSchedules(
            [oldLocationId, newLocationId],
            client
        );

        const currentOldLocation = await getStaffLocation(
            oldStaffId,
            client
        );

        const currentNewLocation = await getStaffLocation(
            newStaffId,
            client
        );

        if (
            currentOldLocation !== oldLocationId ||
            currentNewLocation !== newLocationId
        ) {
            await client.query("ROLLBACK");

            return {
                error: "Staff location changed. Please try again.",
                statusCode: 409
            };
        }

        // Verify existing assignment
        const existing = await client.query(
            `SELECT *
             FROM staff_services
             WHERE staff_id = $1
             AND service_id = $2`,
            [oldStaffId, oldServiceId]
        );

        if (existing.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Staff-service assignment not found",
                statusCode: 404
            };
        }

        const assignmentChanged =
            oldStaffId.toLowerCase() !==
                newStaffId.toLowerCase() ||
            oldServiceId.toLowerCase() !==
                newServiceId.toLowerCase();

        // Protect bookings only if assignment changes
        if (assignmentChanged) {
            const affectedBookings =
                await getActiveBookingsByStaffService(
                    oldStaffId,
                    oldServiceId,
                    client
                );

            if (affectedBookings.length > 0) {
                await client.query("ROLLBACK");

                return {
                    error: "Cannot modify assignment with active confirmed bookings",
                    statusCode: 409,
                    affectedBookings
                };
            }
        }

        const result = await client.query(
            `UPDATE staff_services
             SET staff_id = $1,
                 service_id = $2
             WHERE staff_id = $3
             AND service_id = $4
             AND EXISTS (
                 SELECT 1
                 FROM staff
                 JOIN locations
                    ON locations.id = staff.location_id
                 JOIN services
                    ON services.organization_id = locations.organization_id
                 WHERE staff.id = $1
                 AND services.id = $2
             )
             RETURNING *;`,
            [
                newStaffId,
                newServiceId,
                oldStaffId,
                oldServiceId
            ]
        );

        if (result.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Invalid staff-service relationship",
                statusCode: 404
            };
        }

        await client.query("COMMIT");

        return {
            data: result.rows[0]
        };

    } catch (error) {
        await client.query("ROLLBACK");

        if (error.code === "23505") {
            return {
                error: "Target staff-service assignment already exists",
                statusCode: 409
            };
        }

        if (error.code === "40P01") {
            return {
                error: "Concurrent modification. Please try again.",
                statusCode: 503
            };
        }

        throw error;

    } finally {
        client.release();
    }
}


// 5. Remove service from staff

async function removeServiceFromStaff(staffId, serviceId) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const locationId = await getStaffLocation(
            staffId,
            client
        );

        if (!locationId) {
            await client.query("ROLLBACK");

            return {
                error: "Staff member not found",
                statusCode: 404
            };
        }

        await lockLocationSchedule(locationId, client);

        const currentLocationId = await getStaffLocation(
            staffId,
            client
        );

        if (currentLocationId !== locationId) {
            await client.query("ROLLBACK");

            return {
                error: "Staff location changed. Please try again.",
                statusCode: 409
            };
        }

        const existing = await client.query(
            `SELECT *
             FROM staff_services
             WHERE staff_id = $1
             AND service_id = $2`,
            [staffId, serviceId]
        );

        if (existing.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Staff-service assignment not found",
                statusCode: 404
            };
        }

        const affectedBookings =
            await getActiveBookingsByStaffService(
                staffId,
                serviceId,
                client
            );

        if (affectedBookings.length > 0) {
            await client.query("ROLLBACK");

            return {
                error: "Cannot remove service assignment with active confirmed bookings",
                statusCode: 409,
                affectedBookings
            };
        }

        const result = await client.query(
            `DELETE FROM staff_services
             WHERE staff_id = $1
             AND service_id = $2
             RETURNING *;`,
            [staffId, serviceId]
        );

        await client.query("COMMIT");

        return {
            data: result.rows[0]
        };

    } catch (error) {
        await client.query("ROLLBACK");

        if (error.code === "40P01") {
            return {
                error: "Concurrent modification. Please try again.",
                statusCode: 503
            };
        }

        throw error;

    } finally {
        client.release();
    }
}


export {
    assignServiceToStaff,
    getServicesByStaff,
    getStaffByService,
    updateStaffService,
    removeServiceFromStaff
};