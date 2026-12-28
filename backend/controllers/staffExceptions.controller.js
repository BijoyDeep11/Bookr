import {
    getStaffExceptionsByRange,
    createStaffException,
    updateStaffException,
    deleteStaffException
} from "../services/staffExceptions.service.js";

import {
    isValidDate
} from "../utils/scheduleValidation.utils.js";

import pool from "../db/pool.js";

const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isValidId = (id) => {
    return typeof id === "string" && uuidRegex.test(id);
};


// 1. Retrieve staff exceptions

const fetchStaffExceptions = async (req, res, next) => {
    try {
        const { staffId, locationId } = req.params;
        const { startDate, endDate } = req.query;

        if (
            !isValidId(staffId) ||
            !isValidId(locationId)
        ) {
            return res.status(400).json({
                message: "Invalid staff or location ID"
            });
        }

        if (
            !isValidDate(startDate) ||
            !isValidDate(endDate)
        ) {
            return res.status(400).json({
                message: "Invalid start or end date"
            });
        }

        if (startDate > endDate) {
            return res.status(400).json({
                message: "Start date cannot be after end date"
            });
        }

        const staff = await pool.query(
            `SELECT id
             FROM staff
             WHERE id = $1
             AND location_id = $2`,
            [staffId, locationId]
        );

        if (staff.rows.length === 0) {
            return res.status(404).json({
                message: "Staff member not found at this location"
            });
        }

        const exceptions =
            await getStaffExceptionsByRange(
                staffId,
                startDate,
                endDate
            );

        return res.status(200).json({
            staffId,
            locationId,
            startDate,
            endDate,
            exceptions
        });

    } catch (error) {
        next(error);
    }
};


// 2. Create staff exception

const addStaffException = async (req, res, next) => {
    try {
        const { staffId, locationId } = req.params;

        if (
            !isValidId(staffId) ||
            !isValidId(locationId)
        ) {
            return res.status(400).json({
                message: "Invalid staff or location ID"
            });
        }

        const result = await createStaffException(
            staffId.toLowerCase(),
            locationId.toLowerCase(),
            req.body
        );

        if (result.error) {
            return res.status(result.statusCode).json({
                message: result.error,
                ...(result.affectedBookings && {
                    affectedBookings: result.affectedBookings
                })
            });
        }

        return res.status(201).json(result.data);

    } catch (error) {
        next(error);
    }
};


// 3. Update staff exception

const modifyStaffException = async (req, res, next) => {
    try {
        const {
            staffId,
            locationId,
            exceptionId
        } = req.params;

        if (
            !isValidId(staffId) ||
            !isValidId(locationId) ||
            !isValidId(exceptionId)
        ) {
            return res.status(400).json({
                message: "Invalid staff, location or exception ID"
            });
        }

        const result = await updateStaffException(
            staffId.toLowerCase(),
            locationId.toLowerCase(),
            exceptionId.toLowerCase(),
            req.body
        );

        if (result.error) {
            return res.status(result.statusCode).json({
                message: result.error,
                ...(result.affectedBookings && {
                    affectedBookings: result.affectedBookings
                })
            });
        }

        return res.status(200).json(result.data);

    } catch (error) {
        next(error);
    }
};


// 4. Delete staff exception

const removeStaffException = async (req, res, next) => {
    try {
        const {
            staffId,
            locationId,
            exceptionId
        } = req.params;

        if (
            !isValidId(staffId) ||
            !isValidId(locationId) ||
            !isValidId(exceptionId)
        ) {
            return res.status(400).json({
                message: "Invalid staff, location or exception ID"
            });
        }

        const result = await deleteStaffException(
            staffId.toLowerCase(),
            locationId.toLowerCase(),
            exceptionId.toLowerCase()
        );

        if (result.error) {
            return res.status(result.statusCode).json({
                message: result.error,
                ...(result.affectedBookings && {
                    affectedBookings: result.affectedBookings
                })
            });
        }

        return res.status(200).json(result.data);

    } catch (error) {
        next(error);
    }
};

export {
    fetchStaffExceptions,
    addStaffException,
    modifyStaffException,
    removeStaffException
};