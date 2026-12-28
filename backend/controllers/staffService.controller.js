import {
    assignServiceToStaff,
    getServicesByStaff,
    getStaffByService,
    updateStaffService,
    removeServiceFromStaff
} from "../services/staffservice.service.js";

const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isValidId = (id) => {
    return typeof id === "string" && uuidRegex.test(id);
};


// 1. Assign service to staff

async function assignServiceToStaffController(req, res, next) {
    try {
        const { staffId } = req.params;
        const { serviceId } = req.body ?? {};

        if (
            !isValidId(staffId) ||
            !isValidId(serviceId)
        ) {
            return res.status(400).json({
                message: "Invalid staff ID or service ID"
            });
        }

        const result = await assignServiceToStaff(
            staffId.toLowerCase(),
            serviceId.toLowerCase()
        );

        if (result.error) {
            return res.status(result.statusCode).json({
                message: result.error
            });
        }

        return res.status(201).json({
            message: "Service assigned to staff successfully",
            data: result.data
        });

    } catch (error) {
        next(error);
    }
}


// 2. Retrieve services by staff

async function getServicesByStaffController(req, res, next) {
    try {
        const { staffId } = req.params;

        if (!isValidId(staffId)) {
            return res.status(400).json({
                message: "Invalid staff ID"
            });
        }

        const services = await getServicesByStaff(
            staffId.toLowerCase()
        );

        return res.status(200).json({
            count: services.length,
            data: services
        });

    } catch (error) {
        next(error);
    }
}


// 3. Retrieve staff by service

async function getStaffByServiceController(req, res, next) {
    try {
        const { serviceId } = req.params;

        if (!isValidId(serviceId)) {
            return res.status(400).json({
                message: "Invalid service ID"
            });
        }

        const staff = await getStaffByService(
            serviceId.toLowerCase()
        );

        return res.status(200).json({
            count: staff.length,
            data: staff
        });

    } catch (error) {
        next(error);
    }
}


// 4. Update staff-service assignment

async function updateStaffServiceController(req, res, next) {
    try {
        const { staffId, serviceId } = req.params;
        const updates = req.body;

        if (
            !isValidId(staffId) ||
            !isValidId(serviceId)
        ) {
            return res.status(400).json({
                message: "Invalid staff ID or service ID"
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
            "newStaffId",
            "newServiceId"
        ];

        const fields = Object.keys(updates);

        if (
            fields.length !== 1 ||
            !allowedFields.includes(fields[0])
        ) {
            return res.status(400).json({
                message: "Provide exactly one of newStaffId or newServiceId"
            });
        }

        const { newStaffId, newServiceId } = updates;

        if (!isValidId(updates[fields[0]])) {
            return res.status(400).json({
                message: "Invalid new staff ID or service ID"
            });
        }

        const result = await updateStaffService(
            staffId.toLowerCase(),
            serviceId.toLowerCase(),
            (newStaffId ?? staffId).toLowerCase(),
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
            message: "Assignment updated successfully",
            data: result.data
        });

    } catch (error) {
        next(error);
    }
}


// 5. Remove service from staff

async function removeServiceFromStaffController(req, res, next) {
    try {
        const { staffId, serviceId } = req.params;

        if (
            !isValidId(staffId) ||
            !isValidId(serviceId)
        ) {
            return res.status(400).json({
                message: "Invalid staff ID or service ID"
            });
        }

        const result = await removeServiceFromStaff(
            staffId.toLowerCase(),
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
            message: "Service removed from staff successfully",
            data: result.data
        });

    } catch (error) {
        next(error);
    }
}


export {
    assignServiceToStaffController,
    getServicesByStaffController,
    getStaffByServiceController,
    updateStaffServiceController,
    removeServiceFromStaffController
};