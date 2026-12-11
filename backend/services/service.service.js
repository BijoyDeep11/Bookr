import pool from "../db/pool.js";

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


async function updateService(organizationId, serviceId, updates) {
    const fields = Object.keys(updates);

    const setClause = fields
        .map((field, index) => `${field} = $${index + 1}`)
        .join(", ");

    const values = Object.values(updates);

    values.push(organizationId, serviceId);

    const result = await pool.query(
        `UPDATE services
         SET ${setClause}, updated_at = NOW()
         WHERE organization_id = $${values.length - 1}
           AND id = $${values.length}
         RETURNING *;`,
        values
    );

    return result.rows[0] ?? null;
}


async function deleteService(organizationId, serviceId) {
    const result = await pool.query(
        `DELETE FROM services
         WHERE organization_id = $1
           AND id = $2
         RETURNING *;`,
        [organizationId, serviceId]
    );

    return result.rows[0] ?? null;
}

const getServiceBookingConfig = async (staffId, serviceId) => {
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

    const result = await pool.query(query, [
        staffId,
        serviceId
    ]);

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