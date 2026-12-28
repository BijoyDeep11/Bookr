import pool from "../db/pool.js";


// 1. Retrieve organizations

async function getOrganizations() {
    const result = await pool.query(
        "SELECT * FROM organizations"
    );

    return result.rows;
}


// 2. Create organization

async function createOrganization({
    name,
    type,
    email
}) {
    const result = await pool.query(
        `INSERT INTO organizations (
            name,
            type,
            email
        )
        VALUES ($1, $2, $3)
        RETURNING *;`,
        [name, type, email]
    );

    return result.rows[0];
}


// 3. Retrieve organization by ID

async function getOrganizationById(id) {
    const result = await pool.query(
        `SELECT *
         FROM organizations
         WHERE id = $1;`,
        [id]
    );

    return result.rows[0];
}


// 4. Update organization

async function updateOrganization(id, updates) {

    const allowedFields = [
        "name",
        "type",
        "email"
    ];

    // Validate update object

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

    // Reject unsupported fields

    if (
        fields.some(
            field => !allowedFields.includes(field)
        )
    ) {
        return {
            error: "Invalid organization update field",
            statusCode: 400
        };
    }

    // Construct safe dynamic SQL

    const values = fields.map(
        field => updates[field]
    );

    const setClause = fields
        .map(
            (field, index) =>
                `${field} = $${index + 1}`
        )
        .join(", ");

    values.push(id);

    const query = `
        UPDATE organizations
        SET ${setClause}, updated_at = NOW()
        WHERE id = $${values.length}
        RETURNING *;
    `;

    try {
        const result = await pool.query(
            query,
            values
        );

        if (result.rows.length === 0) {
            return {
                error: "Organization not found",
                statusCode: 404
            };
        }

        return {
            data: result.rows[0]
        };

    } catch (error) {

        if (error.code === "23505") {
            return {
                error: "Organization conflicts with an existing record",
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


// 5. Delete organization

async function deleteOrganization(id) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // Verify and lock organization

        const existingResult = await client.query(
            `SELECT id
             FROM organizations
             WHERE id = $1
             FOR UPDATE;`,
            [id]
        );

        if (existingResult.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Organization not found",
                statusCode: 404
            };
        }

        // Check dependent entities

        const dependenciesResult = await client.query(
            `SELECT
                EXISTS (
                    SELECT 1
                    FROM locations
                    WHERE organization_id = $1
                ) AS has_locations,

                EXISTS (
                    SELECT 1
                    FROM services
                    WHERE organization_id = $1
                ) AS has_services;`,
            [id]
        );

        const {
            has_locations,
            has_services
        } = dependenciesResult.rows[0];

        // Reject deletion if dependencies exist

        if (has_locations || has_services) {
            await client.query("ROLLBACK");

            return {
                error: "Remove dependent locations and services before deleting this organization",
                statusCode: 409,
                dependencies: {
                    locations: has_locations,
                    services: has_services
                }
            };
        }

        // Delete organization

        const result = await client.query(
            `DELETE FROM organizations
             WHERE id = $1
             RETURNING *;`,
            [id]
        );

        await client.query("COMMIT");

        return {
            data: result.rows[0]
        };

    } catch (error) {
        await client.query("ROLLBACK");

        if (error.code === "23503") {
            return {
                error: "Cannot delete organization because dependent records exist",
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
    getOrganizations,
    createOrganization,
    getOrganizationById,
    updateOrganization,
    deleteOrganization
};