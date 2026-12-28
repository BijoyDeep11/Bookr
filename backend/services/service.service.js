import pool from "../db/pool.js";

import {
    lockLocationSchedules
} from "../utils/locking.utils.js";

import {
    hasServiceBookingHistory
} from "../repositories/booking.repository.js";


// 1. Create service

async function createService({
    name,
    type,
    price,
    duration,
    buffer_after = 0,
    organizationId
}) {
    const result = await pool.query(
        `INSERT INTO services (
            name,
            type,
            price,
            duration,
            buffer_after,
            organization_id
        )
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING *;`,
        [
            name,
            type ?? null,
            price ?? null,
            duration ?? null,
            buffer_after,
            organizationId
        ]
    );

    return result.rows[0];
}


// 2. Retrieve services by organization

async function getServicesByOrganization(organizationId) {
    const result = await pool.query(
        `SELECT *
         FROM services
         WHERE organization_id = $1
         ORDER BY created_at DESC;`,
        [organizationId]
    );

    return result.rows;
}


// 3. Retrieve service by ID

async function getServiceById(organizationId, serviceId) {
    const result = await pool.query(
        `SELECT *
         FROM services
         WHERE organization_id = $1
           AND id = $2;`,
        [organizationId, serviceId]
    );

    return result.rows[0] ?? null;
}


// 4. Update service

async function updateService(
    organizationId,
    serviceId,
    updates
) {
    const allowedFields = [
        "name",
        "type",
        "price",
        "duration",
        "buffer_after"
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
            error: "Invalid service update field",
            statusCode: 400
        };
    }

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // Retrieve and lock existing service

        const existingResult = await client.query(
            `SELECT *
             FROM services
             WHERE organization_id = $1
               AND id = $2
             FOR UPDATE;`,
            [organizationId, serviceId]
        );

        if (existingResult.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Service not found for this organization",
                statusCode: 404
            };
        }

        const existingService = existingResult.rows[0];

        // Validate combined booking configuration

        const proposedService = {
            ...existingService,
            ...updates
        };

        const {
            duration,
            buffer_after
        } = proposedService;

        if (
            !Number.isInteger(duration) ||
            duration <= 0
        ) {
            await client.query("ROLLBACK");

            return {
                error: "Service duration must be a positive integer",
                statusCode: 400
            };
        }

        if (
            !Number.isInteger(buffer_after) ||
            buffer_after < 0
        ) {
            await client.query("ROLLBACK");

            return {
                error: "Service buffer must be a non-negative integer",
                statusCode: 400
            };
        }

        if (duration + buffer_after > 1440) {
            await client.query("ROLLBACK");

            return {
                error: "Service duration and buffer cannot exceed 24 hours",
                statusCode: 400
            };
        }

        // Construct safe dynamic update

        const setClause = fields
            .map(
                (field, index) =>
                    `${field} = $${index + 1}`
            )
            .join(", ");

        const values = Object.values(updates);

        values.push(organizationId, serviceId);

        const result = await client.query(
            `UPDATE services
             SET ${setClause}, updated_at = NOW()
             WHERE organization_id = $${values.length - 1}
               AND id = $${values.length}
             RETURNING *;`,
            values
        );

        await client.query("COMMIT");

        return {
            data: result.rows[0]
        };

    } catch (error) {
        await client.query("ROLLBACK");

        if (error.code === "23505") {
            return {
                error: "Service conflicts with an existing record",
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


// 5. Delete service

async function deleteService(
    organizationId,
    serviceId
) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // Retrieve all existing organization locations

        const locationsResult = await client.query(
            `SELECT id
             FROM locations
             WHERE organization_id = $1;`,
            [organizationId]
        );

        const locationIds =
            locationsResult.rows.map(
                location => location.id
            );

        // Coordinate with booking and assignment operations

        await lockLocationSchedules(
            locationIds,
            client
        );

        // Lock the service record

        const existingResult = await client.query(
            `SELECT id
             FROM services
             WHERE organization_id = $1
               AND id = $2
             FOR UPDATE;`,
            [organizationId, serviceId]
        );

        if (existingResult.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Service not found for this organization",
                statusCode: 404
            };
        }

        // Preserve booking history

        const hasBookings =
            await hasServiceBookingHistory(
                serviceId,
                client
            );

        if (hasBookings) {
            await client.query("ROLLBACK");

            return {
                error: "Cannot delete service with existing booking records",
                statusCode: 409
            };
        }

        // Check dependent assignments

        const dependenciesResult = await client.query(
            `SELECT
                EXISTS (
                    SELECT 1
                    FROM staff_services
                    WHERE service_id = $1
                ) AS has_staff_assignments,

                EXISTS (
                    SELECT 1
                    FROM location_services
                    WHERE service_id = $1
                ) AS has_location_assignments;`,
            [serviceId]
        );

        const {
            has_staff_assignments,
            has_location_assignments
        } = dependenciesResult.rows[0];

        if (
            has_staff_assignments ||
            has_location_assignments
        ) {
            await client.query("ROLLBACK");

            return {
                error: "Remove staff and location assignments before deleting this service",
                statusCode: 409,
                dependencies: {
                    staffAssignments: has_staff_assignments,
                    locationAssignments: has_location_assignments
                }
            };
        }

        const result = await client.query(
            `DELETE FROM services
             WHERE organization_id = $1
               AND id = $2
             RETURNING *;`,
            [organizationId, serviceId]
        );

        await client.query("COMMIT");

        return {
            data: result.rows[0]
        };

    } catch (error) {
        await client.query("ROLLBACK");

        if (error.code === "23503") {
            return {
                error: "Cannot delete service because dependent records exist",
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


// 6. Retrieve service booking configuration

const getServiceBookingConfig = async (
    staffId,
    serviceId
) => {
    const query = `
        SELECT
            s.id AS service_id,
            s.name AS service_name,
            s.duration,
            s.buffer_after,
            s.price,
            st.id AS staff_id,
            st.location_id,

            EXISTS (
                SELECT 1
                FROM staff_services ss
                WHERE ss.staff_id = st.id
                AND ss.service_id = s.id
            ) AS staff_provides_service,

            EXISTS (
                SELECT 1
                FROM location_services ls
                WHERE ls.location_id = st.location_id
                AND ls.service_id = s.id
            ) AS location_offers_service

        FROM services s
        CROSS JOIN staff st
        WHERE s.id = $2
        AND st.id = $1;
    `;

    const result = await pool.query(
        query,
        [staffId, serviceId]
    );

    return result.rows[0] || null;
};


export {
    createService,
    getServicesByOrganization,
    getServiceById,
    updateService,
    deleteService,
    getServiceBookingConfig
};