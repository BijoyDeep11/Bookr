import pool from "../db/pool.js";

import {
    getOrganizationById
} from "./organization.service.js";

import {
    lockLocationSchedule
} from "../utils/locking.utils.js";

import {
    hasLocationBookingHistory
} from "../repositories/booking.repository.js";


// 1. Create location

async function createLocation({
    name,
    address,
    organizationId
}) {
    const organization =
        await getOrganizationById(organizationId);

    if (!organization) {
        const error = new Error("Organization not found");
        error.statusCode = 404;
        throw error;
    }

    const result = await pool.query(
        `INSERT INTO locations (
            name,
            address,
            organization_id
        )
        VALUES ($1, $2, $3)
        RETURNING *;`,
        [name, address, organizationId]
    );

    return result.rows[0];
}


// 2. Retrieve locations

async function getLocations(organizationId) {
    const organization =
        await getOrganizationById(organizationId);

    if (!organization) {
        const error = new Error("Organization not found");
        error.statusCode = 404;
        throw error;
    }

    const result = await pool.query(
        `SELECT *
         FROM locations
         WHERE organization_id = $1;`,
        [organizationId]
    );

    return result.rows;
}


// 3. Retrieve location by ID

async function getLocationById(
    organizationId,
    locationId
) {
    const organization =
        await getOrganizationById(organizationId);

    if (!organization) {
        const error = new Error("Organization not found");
        error.statusCode = 404;
        throw error;
    }

    const result = await pool.query(
        `SELECT *
         FROM locations
         WHERE organization_id = $1
           AND id = $2;`,
        [organizationId, locationId]
    );

    return result.rows[0] ?? null;
}


// 4. Update location

async function updateLocation(
    organizationId,
    locationId,
    updates
) {
    const allowedFields = [
        "name",
        "address"
    ];

    if (
        !updates ||
        typeof updates !== "object" ||
        Array.isArray(updates)
    ) {
        return {
            error: "Invalid update data",
            statusCode: 400
        };
    }

    const fields = Object.keys(updates);

    if (fields.length === 0) {
        return {
            error: "No fields provided for update",
            statusCode: 400
        };
    }

    if (
        fields.some(
            field => !allowedFields.includes(field)
        )
    ) {
        return {
            error: "Invalid location update field",
            statusCode: 400
        };
    }

    const organization =
        await getOrganizationById(organizationId);

    if (!organization) {
        return {
            error: "Organization not found",
            statusCode: 404
        };
    }

    const setClause = fields
        .map(
            (field, index) =>
                `${field} = $${index + 1}`
        )
        .join(", ");

    const values = Object.values(updates);

    values.push(locationId, organizationId);

    try {
        const result = await pool.query(
            `UPDATE locations
             SET ${setClause}, updated_at = NOW()
             WHERE id = $${values.length - 1}
               AND organization_id = $${values.length}
             RETURNING *;`,
            values
        );

        if (result.rows.length === 0) {
            return {
                error: "Location not found for this organization",
                statusCode: 404
            };
        }

        return {
            data: result.rows[0]
        };

    } catch (error) {

        if (error.code === "23505") {
            return {
                error: "Location conflicts with an existing record",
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
    }
}


// 5. Delete location

async function deleteLocation(
    organizationId,
    locationId
) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // Coordinate with booking and schedule operations

        await lockLocationSchedule(
            locationId,
            client
        );

        // Verify organization exists

        const organizationResult = await client.query(
            `SELECT id
             FROM organizations
             WHERE id = $1;`,
            [organizationId]
        );

        if (organizationResult.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Organization not found",
                statusCode: 404
            };
        }

        // Verify and lock the location

        const existingResult = await client.query(
            `SELECT id
             FROM locations
             WHERE id = $1
               AND organization_id = $2
             FOR UPDATE;`,
            [locationId, organizationId]
        );

        if (existingResult.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Location not found for this organization",
                statusCode: 404
            };
        }

        // Protect booking history

        const hasBookings =
            await hasLocationBookingHistory(
                locationId,
                client
            );

        if (hasBookings) {
            await client.query("ROLLBACK");

            return {
                error: "Cannot delete location with existing booking records",
                statusCode: 409
            };
        }

        // Check dependent records

        const dependenciesResult = await client.query(
            `SELECT
                EXISTS (
                    SELECT 1
                    FROM staff
                    WHERE location_id = $1
                ) AS has_staff,

                EXISTS (
                    SELECT 1
                    FROM location_services
                    WHERE location_id = $1
                ) AS has_service_assignments,

                EXISTS (
                    SELECT 1
                    FROM location_business_hours
                    WHERE location_id = $1
                ) AS has_business_hours;`,
            [locationId]
        );

        const {
            has_staff,
            has_service_assignments,
            has_business_hours
        } = dependenciesResult.rows[0];

        if (
            has_staff ||
            has_service_assignments ||
            has_business_hours
        ) {
            await client.query("ROLLBACK");

            return {
                error: "Remove dependent records before deleting this location",
                statusCode: 409,
                dependencies: {
                    staff: has_staff,
                    serviceAssignments: has_service_assignments,
                    businessHours: has_business_hours
                }
            };
        }

        // Delete the location

        const result = await client.query(
            `DELETE FROM locations
             WHERE id = $1
               AND organization_id = $2
             RETURNING *;`,
            [locationId, organizationId]
        );

        await client.query("COMMIT");

        return {
            data: result.rows[0]
        };

    } catch (error) {
        await client.query("ROLLBACK");

        if (error.code === "23503") {
            return {
                error: "Cannot delete location because dependent records exist",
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


export {
    createLocation,
    getLocations,
    getLocationById,
    updateLocation,
    deleteLocation
};