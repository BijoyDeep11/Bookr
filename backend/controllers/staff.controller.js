import {
    createStaff,
    getStaffByLocation,
    getStaffById,
    updateStaff,
    deleteStaff
} from "../services/staff.service.js";

import {
    getLocationById
} from "../services/location.service.js";

const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isValidId = (id) => {
    return typeof id === "string" && uuidRegex.test(id);
};

const optionalStringFields = {
    phone: 20,
    email: 255,
    gender: 20,
    designation: 50
};

const isValidString = (value, maxLength) => {
    return (
        typeof value === "string" &&
        value.trim().length > 0 &&
        value.trim().length <= maxLength
    );
};

const isValidAge = (age) => {
    return (
        Number.isInteger(age) &&
        age >= 0 &&
        age <= 2147483647
    );
};


// 1. Create staff

async function createStaffController(req, res, next) {
    try {
        const { organizationId, locationId } = req.params;

        if (
            !isValidId(organizationId) ||
            !isValidId(locationId)
        ) {
            return res.status(400).json({
                message: "Invalid organization ID or location ID"
            });
        }

        // Validate request body

        if (
            !req.body ||
            typeof req.body !== "object" ||
            Array.isArray(req.body)
        ) {
            return res.status(400).json({
                message: "Invalid request body"
            });
        }

        const {
            name,
            phone,
            email,
            age,
            gender,
            designation
        } = req.body;

        // Validate name

        if (!isValidString(name, 50)) {
            return res.status(400).json({
                message: "Name is required and must be at most 50 characters"
            });
        }

        // Validate optional string fields

        for (const [field, maxLength] of Object.entries(optionalStringFields)) {
            const value = req.body[field];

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
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
        ) {
            return res.status(400).json({
                message: "Invalid email format"
            });
        }

        // Validate age

        if (
            age !== undefined &&
            age !== null &&
            !isValidAge(age)
        ) {
            return res.status(400).json({
                message: "Age must be a non-negative integer within the supported range"
            });
        }

        // Verify organization-location relationship

        const location = await getLocationById(
            organizationId,
            locationId
        );

        if (!location) {
            return res.status(404).json({
                message: "Location not found for this organization"
            });
        }

        // Create staff member

        const staff = await createStaff({
            name: name.trim(),
            phone: phone?.trim() ?? null,
            email: email?.trim() ?? null,
            age: age ?? null,
            gender: gender?.trim() ?? null,
            designation: designation?.trim() ?? null,
            locationId: locationId.toLowerCase()
        });

        return res.status(201).json({
            message: "Staff created successfully",
            data: staff
        });

    } catch (error) {
        next(error);
    }
}


// 2. Retrieve staff by location

async function getStaffByLocationController(req, res, next) {
    try {
        const { organizationId, locationId } = req.params;

        if (
            !isValidId(organizationId) ||
            !isValidId(locationId)
        ) {
            return res.status(400).json({
                message: "Invalid organization ID or location ID"
            });
        }

        // Verify organization-location relationship

        const location = await getLocationById(
            organizationId,
            locationId
        );

        if (!location) {
            return res.status(404).json({
                message: "Location not found for this organization"
            });
        }

        const staff = await getStaffByLocation(locationId);

        return res.status(200).json({
            count: staff.length,
            data: staff
        });

    } catch (error) {
        next(error);
    }
}


// 3. Retrieve staff by ID

async function getStaffByIdController(req, res, next) {
    try {
        const {
            organizationId,
            locationId,
            staffId
        } = req.params;

        if (
            !isValidId(organizationId) ||
            !isValidId(locationId) ||
            !isValidId(staffId)
        ) {
            return res.status(400).json({
                message: "Invalid organization, location, or staff ID"
            });
        }

        // Verify organization-location relationship

        const location = await getLocationById(
            organizationId,
            locationId
        );

        if (!location) {
            return res.status(404).json({
                message: "Location not found for this organization"
            });
        }

        const staff = await getStaffById(
            locationId,
            staffId
        );

        if (!staff) {
            return res.status(404).json({
                message: "Staff member not found at this location"
            });
        }

        return res.status(200).json({
            data: staff
        });

    } catch (error) {
        next(error);
    }
}


// 4. Update staff

async function updateStaffController(req, res, next) {
    try {
        const {
            organizationId,
            locationId,
            staffId
        } = req.params;

        const allowedFields = [
            "name",
            "phone",
            "email",
            "age",
            "gender",
            "designation",
            "location_id"
        ];

        // Validate route parameters

        if (
            !isValidId(organizationId) ||
            !isValidId(locationId) ||
            !isValidId(staffId)
        ) {
            return res.status(400).json({
                message: "Invalid organization, location, or staff ID"
            });
        }

        // Validate request body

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

        const updates = {};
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

        // Validate name

        if (
            "name" in body &&
            !isValidString(body.name, 50)
        ) {
            return res.status(400).json({
                message: "Name must be a non-empty string of at most 50 characters"
            });
        }

        // Validate optional string fields

        for (const [field, maxLength] of Object.entries(optionalStringFields)) {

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
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())
        ) {
            return res.status(400).json({
                message: "Invalid email format"
            });
        }

        // Validate age

        if (
            "age" in body &&
            body.age !== null &&
            !isValidAge(body.age)
        ) {
            return res.status(400).json({
                message: "Age must be a non-negative integer within the supported range"
            });
        }

        // Validate target location during transfer

        if (
            "location_id" in body &&
            !isValidId(body.location_id)
        ) {
            return res.status(400).json({
                message: "Invalid target location ID"
            });
        }

        // Normalize supplied fields

        for (const field of suppliedFields) {
            const value = body[field];

            updates[field] =
                typeof value === "string"
                    ? value.trim()
                    : value;
        }

        if ("location_id" in updates) {
            updates.location_id =
                updates.location_id.toLowerCase();
        }

        // Verify original organization-location relationship

        const location = await getLocationById(
            organizationId,
            locationId
        );

        if (!location) {
            return res.status(404).json({
                message: "Location not found for this organization"
            });
        }

        // Determine whether this is a transfer

        const isTransfer =
            "location_id" in updates &&
            updates.location_id !== locationId.toLowerCase();

        // Execute protected update

        const result = await updateStaff(
            locationId.toLowerCase(),
            staffId.toLowerCase(),
            updates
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
            message: isTransfer
                ? "Staff transferred successfully"
                : "Staff updated successfully",
            data: result.data
        });

    } catch (error) {
        next(error);
    }
}


// 5. Delete staff

async function deleteStaffController(req, res, next) {
    try {
        const {
            organizationId,
            locationId,
            staffId
        } = req.params;

        if (
            !isValidId(organizationId) ||
            !isValidId(locationId) ||
            !isValidId(staffId)
        ) {
            return res.status(400).json({
                message: "Invalid organization, location, or staff ID"
            });
        }

        // Verify organization-location relationship

        const location = await getLocationById(
            organizationId,
            locationId
        );

        if (!location) {
            return res.status(404).json({
                message: "Location not found for this organization"
            });
        }

        // Execute protected deletion

        const result = await deleteStaff(
            locationId.toLowerCase(),
            staffId.toLowerCase()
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
            message: "Staff deleted successfully",
            data: result.data
        });

    } catch (error) {
        next(error);
    }
}


export {
    createStaffController,
    getStaffByLocationController,
    getStaffByIdController,
    updateStaffController,
    deleteStaffController
};