import {
    createService,
    getServicesByOrganization,
    getServiceById,
    updateService,
    deleteService
} from "../services/service.service.js";

import {
    getOrganizationById
} from "../services/organization.service.js";

const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isValidId = (id) => {
    return typeof id === "string" && uuidRegex.test(id);
};

const isValidPrice = (price) => {
    return (
        typeof price === "number" &&
        Number.isFinite(price) &&
        price >= 0 &&
        price <= 99999999.99 &&
        Number(price.toFixed(2)) === price
    );
};

const isValidDuration = (duration) => {
    return (
        Number.isInteger(duration) &&
        duration > 0 &&
        duration <= 1440
    );
};

const isValidBuffer = (buffer) => {
    return (
        Number.isInteger(buffer) &&
        buffer >= 0 &&
        buffer <= 1439
    );
};


// 1. Create service

async function createServiceController(req, res, next) {
    try {
        const { organizationId } = req.params;

        if (!isValidId(organizationId)) {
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

        const {
            name,
            type,
            price,
            duration,
            buffer_after = 0
        } = body;

        // Validate required name

        if (
            typeof name !== "string" ||
            name.trim().length === 0 ||
            name.trim().length > 50
        ) {
            return res.status(400).json({
                message: "Name is required and must be at most 50 characters"
            });
        }

        // Validate optional type

        if (
            type !== undefined &&
            type !== null &&
            (
                typeof type !== "string" ||
                type.trim().length === 0 ||
                type.trim().length > 50
            )
        ) {
            return res.status(400).json({
                message: "Type must be a non-empty string of at most 50 characters"
            });
        }

        // Validate required price

        if (!isValidPrice(price)) {
            return res.status(400).json({
                message: "Price is required and must be a non-negative number with at most 2 decimal places"
            });
        }

        // Validate required duration

        if (!isValidDuration(duration)) {
            return res.status(400).json({
                message: "Duration must be an integer between 1 and 1440 minutes"
            });
        }

        // Validate buffer

        if (!isValidBuffer(buffer_after)) {
            return res.status(400).json({
                message: "Buffer must be an integer between 0 and 1439 minutes"
            });
        }

        // Validate combined occupancy

        if (duration + buffer_after > 1440) {
            return res.status(400).json({
                message: "Service duration and buffer cannot exceed 24 hours"
            });
        }

        // Verify organization

        const organization =
            await getOrganizationById(organizationId);

        if (!organization) {
            return res.status(404).json({
                message: "Organization not found"
            });
        }

        const service = await createService({
            name: name.trim(),
            type: type?.trim() ?? null,
            price,
            duration,
            buffer_after,
            organizationId: organizationId.toLowerCase()
        });

        return res.status(201).json({
            message: "Service created successfully",
            data: service
        });

    } catch (error) {
        next(error);
    }
}


// 2. Retrieve services by organization

async function getServicesByOrganizationController(
    req,
    res,
    next
) {
    try {
        const { organizationId } = req.params;

        if (!isValidId(organizationId)) {
            return res.status(400).json({
                message: "Invalid organization ID"
            });
        }

        const organization =
            await getOrganizationById(organizationId);

        if (!organization) {
            return res.status(404).json({
                message: "Organization not found"
            });
        }

        const services =
            await getServicesByOrganization(organizationId);

        return res.status(200).json({
            count: services.length,
            data: services
        });

    } catch (error) {
        next(error);
    }
}


// 3. Retrieve service by ID

async function getServiceByIdController(req, res, next) {
    try {
        const {
            organizationId,
            serviceId
        } = req.params;

        if (
            !isValidId(organizationId) ||
            !isValidId(serviceId)
        ) {
            return res.status(400).json({
                message: "Invalid organization ID or service ID"
            });
        }

        const organization =
            await getOrganizationById(organizationId);

        if (!organization) {
            return res.status(404).json({
                message: "Organization not found"
            });
        }

        const service = await getServiceById(
            organizationId,
            serviceId
        );

        if (!service) {
            return res.status(404).json({
                message: "Service not found for this organization"
            });
        }

        return res.status(200).json({
            data: service
        });

    } catch (error) {
        next(error);
    }
}


// 4. Update service

async function updateServiceController(req, res, next) {
    try {
        const {
            organizationId,
            serviceId
        } = req.params;

        const allowedFields = [
            "name",
            "type",
            "price",
            "duration",
            "buffer_after"
        ];

        if (
            !isValidId(organizationId) ||
            !isValidId(serviceId)
        ) {
            return res.status(400).json({
                message: "Invalid organization ID or service ID"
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

        const invalidFields = suppliedFields.filter(
            field => !allowedFields.includes(field)
        );

        if (invalidFields.length > 0) {
            return res.status(400).json({
                message: `Invalid fields: ${invalidFields.join(", ")}`
            });
        }

        // Validate name

        if (
            "name" in body &&
            (
                typeof body.name !== "string" ||
                body.name.trim().length === 0 ||
                body.name.trim().length > 50
            )
        ) {
            return res.status(400).json({
                message: "Name must be a non-empty string of at most 50 characters"
            });
        }

        // Validate optional type

        if (
            "type" in body &&
            body.type !== null &&
            (
                typeof body.type !== "string" ||
                body.type.trim().length === 0 ||
                body.type.trim().length > 50
            )
        ) {
            return res.status(400).json({
                message: "Type must be a non-empty string of at most 50 characters"
            });
        }

        // Validate price

        if (
            "price" in body &&
            !isValidPrice(body.price)
        ) {
            return res.status(400).json({
                message: "Price must be a non-negative number with at most 2 decimal places"
            });
        }

        // Validate duration

        if (
            "duration" in body &&
            !isValidDuration(body.duration)
        ) {
            return res.status(400).json({
                message: "Duration must be an integer between 1 and 1440 minutes"
            });
        }

        // Validate buffer

        if (
            "buffer_after" in body &&
            !isValidBuffer(body.buffer_after)
        ) {
            return res.status(400).json({
                message: "Buffer must be an integer between 0 and 1439 minutes"
            });
        }

        // Normalize supplied values

        const updates = {};

        for (const field of suppliedFields) {
            const value = body[field];

            updates[field] =
                typeof value === "string"
                    ? value.trim()
                    : value;
        }

        // Verify organization

        const organization =
            await getOrganizationById(organizationId);

        if (!organization) {
            return res.status(404).json({
                message: "Organization not found"
            });
        }

        // Execute protected update

        const result = await updateService(
            organizationId.toLowerCase(),
            serviceId.toLowerCase(),
            updates
        );

        if (result.error) {
            return res.status(result.statusCode).json({
                message: result.error
            });
        }

        return res.status(200).json({
            message: "Service updated successfully",
            data: result.data
        });

    } catch (error) {
        next(error);
    }
}


// 5. Delete service

async function deleteServiceController(req, res, next) {
    try {
        const {
            organizationId,
            serviceId
        } = req.params;

        if (
            !isValidId(organizationId) ||
            !isValidId(serviceId)
        ) {
            return res.status(400).json({
                message: "Invalid organization ID or service ID"
            });
        }

        const organization =
            await getOrganizationById(organizationId);

        if (!organization) {
            return res.status(404).json({
                message: "Organization not found"
            });
        }

        const result = await deleteService(
            organizationId.toLowerCase(),
            serviceId.toLowerCase()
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
            message: "Service deleted successfully",
            data: result.data
        });

    } catch (error) {
        next(error);
    }
}


export {
    createServiceController,
    getServicesByOrganizationController,
    getServiceByIdController,
    updateServiceController,
    deleteServiceController
};