import {
    assignServiceToLocation,
    getServicesByLocation,
    getLocationsByService,
    updateLocationService,
    removeServiceFromLocation
} from "../services/locationService.service.js";

const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isValidId = (id) => {
    return typeof id === "string" && uuidRegex.test(id);
};


// 1. Assign service to location

async function assignServiceToLocationController(req, res, next) {
    try {
        const { locationId } = req.params;
        const { serviceId } = req.body ?? {};

        if (
            !isValidId(locationId) ||
            !isValidId(serviceId)
        ) {
            return res.status(400).json({
                message: "Invalid location ID or service ID"
            });
        }

        const result = await assignServiceToLocation(
            locationId.toLowerCase(),
            serviceId.toLowerCase()
        );

        if (result.error) {
            return res.status(result.statusCode).json({
                message: result.error
            });
        }

        return res.status(201).json({
            message: "Service assigned to location successfully",
            data: result.data
        });

    } catch (error) {
        next(error);
    }
}


// 2. Retrieve services by location

async function getServicesByLocationController(req, res, next) {
    try {
        const { locationId } = req.params;

        if (!isValidId(locationId)) {
            return res.status(400).json({
                message: "Invalid location ID"
            });
        }

        const services = await getServicesByLocation(
            locationId.toLowerCase()
        );

        return res.status(200).json({
            count: services.length,
            data: services
        });

    } catch (error) {
        next(error);
    }
}


// 3. Retrieve locations by service

async function getLocationsByServiceController(req, res, next) {
    try {
        const { serviceId } = req.params;

        if (!isValidId(serviceId)) {
            return res.status(400).json({
                message: "Invalid service ID"
            });
        }

        const locations = await getLocationsByService(
            serviceId.toLowerCase()
        );

        return res.status(200).json({
            count: locations.length,
            data: locations
        });

    } catch (error) {
        next(error);
    }
}


// 4. Update location-service assignment

async function updateLocationServiceController(req, res, next) {
    try {
        const { locationId, serviceId } = req.params;
        const updates = req.body;

        if (
            !isValidId(locationId) ||
            !isValidId(serviceId)
        ) {
            return res.status(400).json({
                message: "Invalid location ID or service ID"
            });
        }

        if (
            !updates ||
            typeof updates !== "object" ||
            Array.isArray(updates)
        ) {
            return res.status(400).json({
                message: "Invalid request body"
            });
        }

        const allowedFields = [
            "newLocationId",
            "newServiceId"
        ];

        const fields = Object.keys(updates);

        if (
            fields.length !== 1 ||
            !allowedFields.includes(fields[0])
        ) {
            return res.status(400).json({
                message: "Provide exactly one of newLocationId or newServiceId"
            });
        }

        const { newLocationId, newServiceId } = updates;

        if (!isValidId(updates[fields[0]])) {
            return res.status(400).json({
                message: "Invalid new location ID or service ID"
            });
        }

        const result = await updateLocationService(
            locationId.toLowerCase(),
            serviceId.toLowerCase(),
            (newLocationId ?? locationId).toLowerCase(),
            (newServiceId ?? serviceId).toLowerCase()
        );

        if (result.error) {
            return res.status(result.statusCode).json({
                message: result.error,
                ...(result.affectedBookings && {
                    affectedBookings: result.affectedBookings
                })
            });
        }

        return res.status(200).json({
            message: "Location-service assignment updated successfully",
            data: result.data
        });

    } catch (error) {
        next(error);
    }
}


// 5. Remove service from location

async function removeServiceFromLocationController(req, res, next) {
    try {
        const { locationId, serviceId } = req.params;

        if (
            !isValidId(locationId) ||
            !isValidId(serviceId)
        ) {
            return res.status(400).json({
                message: "Invalid location ID or service ID"
            });
        }

        const result = await removeServiceFromLocation(
            locationId.toLowerCase(),
            serviceId.toLowerCase()
        );

        if (result.error) {
            return res.status(result.statusCode).json({
                message: result.error,
                ...(result.affectedBookings && {
                    affectedBookings: result.affectedBookings
                })
            });
        }

        return res.status(200).json({
            message: "Service removed from location successfully",
            data: result.data
        });

    } catch (error) {
        next(error);
    }
}


export {
    assignServiceToLocationController,
    getServicesByLocationController,
    getLocationsByServiceController,
    updateLocationServiceController,
    removeServiceFromLocationController
};