import {
    createLocation,
    getLocations,
    getLocationById,
    updateLocation,
    deleteLocation
} from "../services/location.service.js";

const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isValidId = (id) => {
    return typeof id === "string" && uuidRegex.test(id);
};


// 1. Create location

async function createLocationController(req, res, next) {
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

        const { name, address } = body;

        // Validate location name

        if (
            typeof name !== "string" ||
            !name.trim() ||
            name.trim().length > 50
        ) {
            return res.status(400).json({
                message: "Location name must be a non-empty string of at most 50 characters"
            });
        }

        // Validate address

        if (
            typeof address !== "string" ||
            !address.trim() ||
            address.trim().length > 100
        ) {
            return res.status(400).json({
                message: "Address must be a non-empty string of at most 100 characters"
            });
        }

        const location = await createLocation({
            name: name.trim(),
            address: address.trim(),
            organizationId: organizationId.toLowerCase()
        });

        return res.status(201).json(location);

    } catch (error) {
        next(error);
    }
}


// 2. Retrieve locations

async function getLocationsController(req, res, next) {
    try {
        const { organizationId } = req.params;

        if (!isValidId(organizationId)) {
            return res.status(400).json({
                message: "Invalid organization ID"
            });
        }

        const locations = await getLocations(
            organizationId.toLowerCase()
        );

        return res.status(200).json(locations);

    } catch (error) {
        next(error);
    }
}


// 3. Retrieve location by ID

async function getLocationByIdController(req, res, next) {
    try {
        const {
            organizationId,
            locationId
        } = req.params;

        if (
            !isValidId(organizationId) ||
            !isValidId(locationId)
        ) {
            return res.status(400).json({
                message: "Invalid organization ID or location ID"
            });
        }

        const location = await getLocationById(
            organizationId.toLowerCase(),
            locationId.toLowerCase()
        );

        if (!location) {
            return res.status(404).json({
                message: "Location not found"
            });
        }

        return res.status(200).json(location);

    } catch (error) {
        next(error);
    }
}


// 4. Update location

async function updateLocationController(req, res, next) {
    try {
        const {
            organizationId,
            locationId
        } = req.params;

        if (
            !isValidId(organizationId) ||
            !isValidId(locationId)
        ) {
            return res.status(400).json({
                message: "Invalid organization ID or location ID"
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

        const allowedFields = [
            "name",
            "address"
        ];

        if (fields.length === 0) {
            return res.status(400).json({
                message: "Provide at least one field to update"
            });
        }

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

            if (
                typeof value !== "string" ||
                !value.trim()
            ) {
                return res.status(400).json({
                    message: `${field} must be a non-empty string`
                });
            }

            if (
                field === "name" &&
                value.trim().length > 50
            ) {
                return res.status(400).json({
                    message: "Location name cannot exceed 50 characters"
                });
            }

            if (
                field === "address" &&
                value.trim().length > 100
            ) {
                return res.status(400).json({
                    message: "Address cannot exceed 100 characters"
                });
            }

            updates[field] = value.trim();
        }

        // Execute protected update

        const result = await updateLocation(
            organizationId.toLowerCase(),
            locationId.toLowerCase(),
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


// 5. Delete location

async function deleteLocationController(req, res, next) {
    try {
        const {
            organizationId,
            locationId
        } = req.params;

        if (
            !isValidId(organizationId) ||
            !isValidId(locationId)
        ) {
            return res.status(400).json({
                message: "Invalid organization ID or location ID"
            });
        }

        // Execute protected deletion

        const result = await deleteLocation(
            organizationId.toLowerCase(),
            locationId.toLowerCase()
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
            message: "Location deleted successfully",
            location: result.data
        });

    } catch (error) {
        next(error);
    }
}


export {
    createLocationController,
    getLocationsController,
    getLocationByIdController,
    updateLocationController,
    deleteLocationController
};