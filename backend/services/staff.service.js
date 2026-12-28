import pool from "../db/pool.js";

import {
    lockLocationSchedule,
    lockLocationSchedules
} from "../utils/locking.utils.js";

import {
    getActiveBookingsByStaff,
    hasStaffBookingHistory
} from "../repositories/booking.repository.js";


// 1. Create staff

async function createStaff({
    name,
    phone,
    email,
    age,
    gender,
    designation,
    locationId
}) {
    const result = await pool.query(
        `INSERT INTO staff (
            name, phone, email, age,
            gender, designation, location_id
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING *;`,
        [
            name,
            phone ?? null,
            email ?? null,
            age ?? null,
            gender ?? null,
            designation ?? null,
            locationId
        ]
    );

    return result.rows[0];
}


// 2. Retrieve staff by location

async function getStaffByLocation(locationId) {
    const result = await pool.query(
        `SELECT *
         FROM staff
         WHERE location_id = $1
         ORDER BY created_at DESC;`,
        [locationId]
    );

    return result.rows;
}


// 3. Retrieve staff by ID

async function getStaffById(locationId, staffId) {
    const result = await pool.query(
        `SELECT *
         FROM staff
         WHERE location_id = $1
           AND id = $2;`,
        [locationId, staffId]
    );

    return result.rows[0] ?? null;
}


// 4. Update staff

async function updateStaff(locationId, staffId, updates) {

    const allowedFields = [
        "name",
        "phone",
        "email",
        "age",
        "gender",
        "designation",
        "location_id"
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

    if (fields.some(field => !allowedFields.includes(field))) {
        return {
            error: "Invalid staff update field",
            statusCode: 400
        };
    }

    const uuidRegex =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (
        fields.includes("location_id") &&
        (
            typeof updates.location_id !== "string" ||
            !uuidRegex.test(updates.location_id)
        )
    ) {
        return {
            error: "Invalid target location ID",
            statusCode: 400
        };
    }

    const targetLocationId =
        (updates.location_id ?? locationId).toLowerCase();

    const isTransfer =
        targetLocationId !== locationId.toLowerCase();

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // Lock original and target locations

        await lockLocationSchedules(
            [locationId, targetLocationId],
            client
        );

        // Verify staff belongs to original location

        const existingResult = await client.query(
            `SELECT staff.*, locations.organization_id
             FROM staff
             JOIN locations
                 ON locations.id = staff.location_id
             WHERE staff.id = $1
               AND staff.location_id = $2
             FOR UPDATE OF staff;`,
            [staffId, locationId]
        );

        if (existingResult.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Staff member not found at this location",
                statusCode: 404
            };
        }

        const existingStaff = existingResult.rows[0];

        // Apply additional protection during transfer

        if (isTransfer) {

            const targetResult = await client.query(
                `SELECT id, organization_id
                 FROM locations
                 WHERE id = $1;`,
                [targetLocationId]
            );

            if (targetResult.rows.length === 0) {
                await client.query("ROLLBACK");

                return {
                    error: "Target location not found",
                    statusCode: 404
                };
            }

            const targetLocation = targetResult.rows[0];

            // Prevent cross-organization transfers

            if (
                targetLocation.organization_id !==
                existingStaff.organization_id
            ) {
                await client.query("ROLLBACK");

                return {
                    error: "Staff cannot be transferred to another organization",
                    statusCode: 409
                };
            }

            // Protect active bookings and buffers

            const affectedBookings =
                await getActiveBookingsByStaff(
                    staffId,
                    client
                );

            if (affectedBookings.length > 0) {
                await client.query("ROLLBACK");

                return {
                    error: "Cannot transfer staff with active bookings or appointment buffers",
                    statusCode: 409,
                    affectedBookings
                };
            }
        }

        // Construct safe dynamic update query

        const setClause = fields
            .map(
                (field, index) =>
                    `${field} = $${index + 1}`
            )
            .join(", ");

        const values = Object.values(updates);

        values.push(staffId, locationId);

        const result = await client.query(
            `UPDATE staff
             SET ${setClause}, updated_at = NOW()
             WHERE id = $${values.length - 1}
               AND location_id = $${values.length}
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
                error: "Staff details conflict with an existing record",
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


// 5. Delete staff

async function deleteStaff(locationId, staffId) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        await lockLocationSchedule(
            locationId,
            client
        );

        // Verify staff exists at this location

        const existingResult = await client.query(
            `SELECT id
             FROM staff
             WHERE id = $1
               AND location_id = $2
             FOR UPDATE;`,
            [staffId, locationId]
        );

        if (existingResult.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Staff member not found at this location",
                statusCode: 404
            };
        }

        // Protect active appointments

        const affectedBookings =
            await getActiveBookingsByStaff(
                staffId,
                client
            );

        if (affectedBookings.length > 0) {
            await client.query("ROLLBACK");

            return {
                error: "Cannot delete staff with active bookings or appointment buffers",
                statusCode: 409,
                affectedBookings
            };
        }

        // Protect historical booking records

        const hasBookings =
            await hasStaffBookingHistory(
                staffId,
                client
            );

        if (hasBookings) {
            await client.query("ROLLBACK");

            return {
                error: "Cannot delete staff with existing booking records",
                statusCode: 409
            };
        }

        const result = await client.query(
            `DELETE FROM staff
             WHERE location_id = $1
               AND id = $2
             RETURNING *;`,
            [locationId, staffId]
        );

        await client.query("COMMIT");

        return {
            data: result.rows[0]
        };

    } catch (error) {
        await client.query("ROLLBACK");

        if (error.code === "23503") {
            return {
                error: "Cannot delete staff because dependent records exist",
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
    createStaff,
    getStaffByLocation,
    getStaffById,
    updateStaff,
    deleteStaff
};