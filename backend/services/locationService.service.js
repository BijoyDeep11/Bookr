import pool from "../db/pool.js";

import {
    lockLocationSchedule,
    lockLocationSchedules
} from "../utils/locking.utils.js";

import {
    getActiveBookingsByLocationService
} from "../repositories/booking.repository.js";


// 1. Assign service to location

async function assignServiceToLocation(locationId, serviceId) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        await lockLocationSchedule(locationId, client);

        const result = await client.query(
            `INSERT INTO location_services (
                location_id,
                service_id
             )
             SELECT locations.id, services.id
             FROM locations
             JOIN services
                 ON services.organization_id =
                    locations.organization_id
             WHERE locations.id = $1
               AND services.id = $2
             RETURNING *;`,
            [locationId, serviceId]
        );

        if (result.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Invalid location-service relationship",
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
                error: "Service is already assigned to this location",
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


// 2. Retrieve services by location

async function getServicesByLocation(locationId) {
    const result = await pool.query(
        `SELECT services.*
         FROM location_services
         JOIN services
             ON services.id = location_services.service_id
         WHERE location_services.location_id = $1
         ORDER BY services.name ASC;`,
        [locationId]
    );

    return result.rows;
}


// 3. Retrieve locations by service

async function getLocationsByService(serviceId) {
    const result = await pool.query(
        `SELECT locations.*
         FROM location_services
         JOIN locations
             ON locations.id = location_services.location_id
         WHERE location_services.service_id = $1
         ORDER BY locations.name ASC;`,
        [serviceId]
    );

    return result.rows;
}


// 4. Update location-service assignment

async function updateLocationService(
    oldLocationId,
    oldServiceId,
    newLocationId,
    newServiceId
) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // Lock original and target locations
        await lockLocationSchedules(
            [oldLocationId, newLocationId],
            client
        );

        // Verify existing assignment
        const existing = await client.query(
            `SELECT *
             FROM location_services
             WHERE location_id = $1
               AND service_id = $2`,
            [oldLocationId, oldServiceId]
        );

        if (existing.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Location-service assignment not found",
                statusCode: 404
            };
        }

        const assignmentChanged =
            oldLocationId.toLowerCase() !==
                newLocationId.toLowerCase() ||
            oldServiceId.toLowerCase() !==
                newServiceId.toLowerCase();

        // Protect active confirmed bookings
        if (assignmentChanged) {
            const affectedBookings =
                await getActiveBookingsByLocationService(
                    oldLocationId,
                    oldServiceId,
                    client
                );

            if (affectedBookings.length > 0) {
                await client.query("ROLLBACK");

                return {
                    error: "Cannot modify location-service assignment with active confirmed bookings",
                    statusCode: 409,
                    affectedBookings
                };
            }
        }

        const result = await client.query(
            `UPDATE location_services
             SET location_id = $1,
                 service_id = $2
             WHERE location_id = $3
               AND service_id = $4
               AND EXISTS (
                   SELECT 1
                   FROM locations
                   JOIN services
                       ON services.organization_id =
                          locations.organization_id
                   WHERE locations.id = $1
                     AND services.id = $2
               )
             RETURNING *;`,
            [
                newLocationId,
                newServiceId,
                oldLocationId,
                oldServiceId
            ]
        );

        if (result.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Invalid location-service relationship",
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
                error: "Target location-service assignment already exists",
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


// 5. Remove service from location

async function removeServiceFromLocation(
    locationId,
    serviceId
) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        await lockLocationSchedule(locationId, client);

        // Verify existing assignment
        const existing = await client.query(
            `SELECT *
             FROM location_services
             WHERE location_id = $1
               AND service_id = $2`,
            [locationId, serviceId]
        );

        if (existing.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Location-service assignment not found",
                statusCode: 404
            };
        }

        // Check active confirmed bookings
        const affectedBookings =
            await getActiveBookingsByLocationService(
                locationId,
                serviceId,
                client
            );

        if (affectedBookings.length > 0) {
            await client.query("ROLLBACK");

            return {
                error: "Cannot remove location-service assignment with active confirmed bookings",
                statusCode: 409,
                affectedBookings
            };
        }

        const result = await client.query(
            `DELETE FROM location_services
             WHERE location_id = $1
               AND service_id = $2
             RETURNING *;`,
            [locationId, serviceId]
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
    assignServiceToLocation,
    getServicesByLocation,
    getLocationsByService,
    updateLocationService,
    removeServiceFromLocation
};