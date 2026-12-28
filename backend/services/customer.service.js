import pool from "../db/pool.js";

import {
    hasCustomerBookingHistory
} from "../repositories/booking.repository.js";


// 1. Create customer

async function createCustomer({
    name,
    address,
    phone,
    email,
    gender
}) {
    const result = await pool.query(
        `INSERT INTO customers (
            name,
            address,
            phone,
            email,
            gender
        )
        VALUES ($1, $2, $3, $4, $5)
        RETURNING *;`,
        [
            name,
            address,
            phone ?? null,
            email ?? null,
            gender ?? null
        ]
    );

    return result.rows[0];
}


// 2. Retrieve all customers

async function getAllCustomers() {
    const result = await pool.query(
        `SELECT *
         FROM customers
         ORDER BY created_at DESC;`
    );

    return result.rows;
}


// 3. Retrieve customer by ID

async function getCustomerById(customerId) {
    const result = await pool.query(
        `SELECT *
         FROM customers
         WHERE id = $1;`,
        [customerId]
    );

    return result.rows[0] ?? null;
}


// 4. Update customer

async function updateCustomer(customerId, updates) {

    const allowedFields = [
        "name",
        "address",
        "phone",
        "email",
        "gender"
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
            error: "Invalid customer update field",
            statusCode: 400
        };
    }

    // Construct safe dynamic SQL

    const setClause = fields
        .map(
            (field, index) =>
                `${field} = $${index + 1}`
        )
        .join(", ");

    const values = Object.values(updates);

    values.push(customerId);

    try {
        const result = await pool.query(
            `UPDATE customers
             SET ${setClause}, updated_at = NOW()
             WHERE id = $${values.length}
             RETURNING *;`,
            values
        );

        if (result.rows.length === 0) {
            return {
                error: "Customer not found",
                statusCode: 404
            };
        }

        return {
            data: result.rows[0]
        };

    } catch (error) {

        if (error.code === "23505") {
            return {
                error: "Customer conflicts with an existing record",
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


// 5. Delete customer

async function deleteCustomer(customerId) {

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // Verify and lock customer record

        const existingResult = await client.query(
            `SELECT id
             FROM customers
             WHERE id = $1
             FOR UPDATE;`,
            [customerId]
        );

        if (existingResult.rows.length === 0) {
            await client.query("ROLLBACK");

            return {
                error: "Customer not found",
                statusCode: 404
            };
        }

        // Protect booking history

        const hasBookings =
            await hasCustomerBookingHistory(
                customerId,
                client
            );

        if (hasBookings) {
            await client.query("ROLLBACK");

            return {
                error: "Cannot delete customer with existing booking records",
                statusCode: 409
            };
        }

        // Delete customer

        const result = await client.query(
            `DELETE FROM customers
             WHERE id = $1
             RETURNING *;`,
            [customerId]
        );

        await client.query("COMMIT");

        return {
            data: result.rows[0]
        };

    } catch (error) {
        await client.query("ROLLBACK");

        if (error.code === "23503") {
            return {
                error: "Cannot delete customer because dependent records exist",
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
    createCustomer,
    getAllCustomers,
    getCustomerById,
    updateCustomer,
    deleteCustomer
};