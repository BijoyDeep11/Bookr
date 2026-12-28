import {
    getOrganizations,
    createOrganization,
    getOrganizationById,
    updateOrganization,
    deleteOrganization
} from "../services/organization.service.js";

const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const allowedFields = [
    "name",
    "type",
    "email"
];

const isValidId = (id) => {
    return typeof id === "string" && uuidRegex.test(id);
};

const isValidEmail = (email) => {
    return (
        typeof email === "string" &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
    );
};


// 1. Retrieve organizations

async function getOrganizationsController(req, res, next) {
    try {
        const response = await getOrganizations();

        return res.status(200).json(response);

    } catch (error) {
        next(error);
    }
}


// 2. Create organization

async function createOrganizationsController(req, res, next) {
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
            type,
            email
        } = body;

        // Validate organization name

        if (
            typeof name !== "string" ||
            !name.trim()
        ) {
            return res.status(400).json({
                message: "Organization name must be a non-empty string"
            });
        }

        // Validate organization type

        if (
            typeof type !== "string" ||
            !type.trim()
        ) {
            return res.status(400).json({
                message: "Organization type must be a non-empty string"
            });
        }

        // Validate optional email

        if (
            email !== undefined &&
            email !== null &&
            !isValidEmail(email)
        ) {
            return res.status(400).json({
                message: "Please provide a valid email address"
            });
        }

        const response = await createOrganization({
            name: name.trim(),
            type: type.trim(),
            email: email?.trim() ?? null
        });

        return res.status(201).json(response);

    } catch (error) {
        next(error);
    }
}


// 3. Retrieve organization by ID

async function getOrganizationByIdController(req, res, next) {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                message: "Invalid organization ID"
            });
        }

        const organization = await getOrganizationById(
            id.toLowerCase()
        );

        if (!organization) {
            return res.status(404).json({
                message: "Organization not found"
            });
        }

        return res.status(200).json(organization);

    } catch (error) {
        next(error);
    }
}


// 4. Update organization

async function updateOrganizationController(req, res, next) {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                message: "Invalid organization ID"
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

        const fields = Object.keys(body);

        if (fields.length === 0) {
            return res.status(400).json({
                message: "Provide at least one field to update"
            });
        }

        // Reject unsupported fields

        const invalidFields = fields.filter(
            field => !allowedFields.includes(field)
        );

        if (invalidFields.length > 0) {
            return res.status(400).json({
                message: `Unsupported fields: ${invalidFields.join(", ")}`
            });
        }

        const updates = {};

        // Validate and normalize supplied fields

        for (const field of fields) {
            const value = body[field];

            if (field === "name" || field === "type") {

                if (
                    typeof value !== "string" ||
                    !value.trim()
                ) {
                    return res.status(400).json({
                        message: `${field} must be a non-empty string`
                    });
                }

                updates[field] = value.trim();
            }

            if (field === "email") {

                if (
                    value !== null &&
                    !isValidEmail(value)
                ) {
                    return res.status(400).json({
                        message: "Please provide a valid email address"
                    });
                }

                updates.email =
                    value === null ? null : value.trim();
            }
        }

        // Execute protected update

        const result = await updateOrganization(
            id.toLowerCase(),
            updates
        );

        if (result.error) {
            return res.status(result.statusCode).json({
                message: result.error
            });
        }

        return res.status(200).json(result.data);

    } catch (error) {
        next(error);
    }
}


// 5. Delete organization

async function deleteOrganizationController(req, res, next) {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                message: "Invalid organization ID"
            });
        }

        // Execute protected deletion

        const result = await deleteOrganization(
            id.toLowerCase()
        );

        if (result.error) {
            return res.status(result.statusCode).json({
                message: result.error,
                ...(result.dependencies && {
                    dependencies: result.dependencies
                })
            });
        }

        return res.status(200).json({
            message: "Organization deleted successfully",
            organization: result.data
        });

    } catch (error) {
        next(error);
    }
}


export {
    getOrganizationsController,
    createOrganizationsController,
    getOrganizationByIdController,
    updateOrganizationController,
    deleteOrganizationController
};