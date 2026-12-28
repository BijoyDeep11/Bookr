import {
    createCustomer,
    getAllCustomers,
    getCustomerById,
    updateCustomer,
    deleteCustomer
} from "../services/customer.service.js";

const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const allowedFields = [
    "name",
    "address",
    "phone",
    "email",
    "gender"
];

const requiredFields = {
    name: 50,
    address: 255
};

const optionalFields = {
    phone: 20,
    email: 255,
    gender: 50
};

const isValidId = (id) => {
    return typeof id === "string" && uuidRegex.test(id);
};

const isValidString = (value, maxLength) => {
    return (
        typeof value === "string" &&
        value.trim().length > 0 &&
        value.trim().length <= maxLength
    );
};

const isValidEmail = (email) => {
    return (
        typeof email === "string" &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
    );
};


// 1. Create customer

async function createCustomerController(req, res, next) {
    try {
        const body = req.body;

        if (
            !body ||
            typeof body !== "object" ||
            Array.isArray(body)
        ) {
            return res.status(400).json({
                message: "Invalid request body"
            });
        }

        const {
            name,
            address,
            phone,
            email,
            gender
        } = body;

        // Validate required fields

        for (const [field, maxLength] of Object.entries(requiredFields)) {

            if (!isValidString(body[field], maxLength)) {
                return res.status(400).json({
                    message: `${field} is required and must be at most ${maxLength} characters`
                });
            }
        }

        // Validate optional fields

        for (const [field, maxLength] of Object.entries(optionalFields)) {

            const value = body[field];

            if (
                value !== undefined &&
                value !== null &&
                !isValidString(value, maxLength)
            ) {
                return res.status(400).json({
                    message: `${field} must be a non-empty string of at most ${maxLength} characters`
                });
            }
        }

        // Validate email format

        if (
            email != null &&
            !isValidEmail(email)
        ) {
            return res.status(400).json({
                message: "Invalid email format"
            });
        }

        const customer = await createCustomer({
            name: name.trim(),
            address: address.trim(),
            phone: phone?.trim() ?? null,
            email: email?.trim() ?? null,
            gender: gender?.trim() ?? null
        });

        return res.status(201).json({
            message: "Customer created successfully",
            data: customer
        });

    } catch (error) {
        next(error);
    }
}


// 2. Retrieve all customers

async function getAllCustomersController(req, res, next) {
    try {
        const customers = await getAllCustomers();

        return res.status(200).json({
            count: customers.length,
            data: customers
        });

    } catch (error) {
        next(error);
    }
}


// 3. Retrieve customer by ID

async function getCustomerByIdController(req, res, next) {
    try {
        const { customerId } = req.params;

        if (!isValidId(customerId)) {
            return res.status(400).json({
                message: "Invalid customer ID"
            });
        }

        const customer = await getCustomerById(
            customerId.toLowerCase()
        );

        if (!customer) {
            return res.status(404).json({
                message: "Customer not found"
            });
        }

        return res.status(200).json({
            data: customer
        });

    } catch (error) {
        next(error);
    }
}


// 4. Update customer

async function updateCustomerController(req, res, next) {
    try {
        const { customerId } = req.params;

        if (!isValidId(customerId)) {
            return res.status(400).json({
                message: "Invalid customer ID"
            });
        }

        const body = req.body;

        if (
            !body ||
            typeof body !== "object" ||
            Array.isArray(body)
        ) {
            return res.status(400).json({
                message: "Invalid request body"
            });
        }

        const suppliedFields = Object.keys(body);

        if (suppliedFields.length === 0) {
            return res.status(400).json({
                message: "Request body cannot be empty"
            });
        }

        // Reject unsupported fields

        const invalidFields = suppliedFields.filter(
            field => !allowedFields.includes(field)
        );

        if (invalidFields.length > 0) {
            return res.status(400).json({
                message: `Invalid fields: ${invalidFields.join(", ")}`
            });
        }

        // Validate supplied required fields

        for (const [field, maxLength] of Object.entries(requiredFields)) {

            if (
                field in body &&
                !isValidString(body[field], maxLength)
            ) {
                return res.status(400).json({
                    message: `${field} must be a non-empty string of at most ${maxLength} characters`
                });
            }
        }

        // Validate supplied optional fields

        for (const [field, maxLength] of Object.entries(optionalFields)) {

            if (
                field in body &&
                body[field] !== null &&
                !isValidString(body[field], maxLength)
            ) {
                return res.status(400).json({
                    message: `${field} must be a non-empty string of at most ${maxLength} characters`
                });
            }
        }

        // Validate email format

        if (
            body.email != null &&
            !isValidEmail(body.email)
        ) {
            return res.status(400).json({
                message: "Invalid email format"
            });
        }

        // Normalize supplied fields

        const updates = {};

        for (const field of suppliedFields) {
            const value = body[field];

            updates[field] =
                typeof value === "string"
                    ? value.trim()
                    : value;
        }

        // Execute protected update

        const result = await updateCustomer(
            customerId.toLowerCase(),
            updates
        );

        if (result.error) {
            return res.status(result.statusCode).json({
                message: result.error
            });
        }

        return res.status(200).json({
            message: "Customer updated successfully",
            data: result.data
        });

    } catch (error) {
        next(error);
    }
}


// 5. Delete customer

async function deleteCustomerController(req, res, next) {
    try {
        const { customerId } = req.params;

        if (!isValidId(customerId)) {
            return res.status(400).json({
                message: "Invalid customer ID"
            });
        }

        // Execute protected deletion

        const result = await deleteCustomer(
            customerId.toLowerCase()
        );

        if (result.error) {
            return res.status(result.statusCode).json({
                message: result.error
            });
        }

        return res.status(200).json({
            message: "Customer deleted successfully",
            data: result.data
        });

    } catch (error) {
        next(error);
    }
}


export {
    createCustomerController,
    getAllCustomersController,
    getCustomerByIdController,
    updateCustomerController,
    deleteCustomerController
};