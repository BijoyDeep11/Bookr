import {
    getWeeklyStaffRules,
    replaceStaffAvailabilityRules
} from "../services/staffAvailabilityRules.service.js";

import pool from "../db/pool.js";

const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fetchWeeklyStaffRules = async (req, res, next) => {
    try {
        const { staffId, locationId } = req.params;

        if (
            !uuidRegex.test(staffId) ||
            !uuidRegex.test(locationId)
        ) {
            return res.status(400).json({
                message: "Invalid staff or location ID"
            });
        }

        // Verify staff belongs to the location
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

        const rules = await getWeeklyStaffRules(staffId);

        return res.status(200).json({
            staffId,
            locationId,
            availabilitySource:
                rules.length > 0 ? "staff" : "location",
            rules
        });

    } catch (error) {
        next(error);
    }
};

const updateWeeklyStaffRules = async (req, res, next) => {
    try {
        const { staffId, locationId } = req.params;

        if (
            !uuidRegex.test(staffId) ||
            !uuidRegex.test(locationId)
        ) {
            return res.status(400).json({
                message: "Invalid staff or location ID"
            });
        }

        const { rules } = req.body ?? {};

        if (!Array.isArray(rules)) {
            return res.status(400).json({
                message: "Rules must be an array"
            });
        }

        const result = await replaceStaffAvailabilityRules(
            staffId.toLowerCase(),
            locationId.toLowerCase(),
            rules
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
    fetchWeeklyStaffRules,
    updateWeeklyStaffRules
};