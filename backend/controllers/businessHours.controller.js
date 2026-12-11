
import {
    getBusinessHours,
    getWeeklyBusinessHours,
    replaceBusinessHours
} from "../services/businessHours.service.js";

const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fetchBusinessHours = async (req, res, next) => {
    try {
        const { locationId } = req.params;
        const { date } = req.query;

        if (!locationId) {
            return res.status(400).json({
                message: "Location ID is required"
            });
        }

        if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            return res.status(400).json({
                message: "A valid date in YYYY-MM-DD format is required"
            });
        }

        const businessHours = await getBusinessHours(
            locationId,
            date
        );

        return res.status(200).json({
            locationId,
            date,
            businessHours
        });

    } catch (error) {
        next(error);
    }
};

const fetchWeeklyBusinessHours = async (req, res, next) => {
    try {
        const { locationId } = req.params;

        if (!locationId || !uuidRegex.test(locationId)) {
            return res.status(400).json({
                message: "Invalid location ID"
            });
        }

        const businessHours =
            await getWeeklyBusinessHours(locationId);

        return res.status(200).json({
            locationId,
            businessHours
        });

    } catch (error) {
        next(error);
    }
};

const updateBusinessHours = async (req, res, next) => {
    try {
        const { locationId, dayOfWeek } = req.params;

        if (!locationId || !uuidRegex.test(locationId)) {
            return res.status(400).json({
                message: "Invalid location ID"
            });
        }

        if (!/^[0-6]$/.test(dayOfWeek)) {
            return res.status(400).json({
                message: "Invalid day of week"
            });
        }

        const { intervals } = req.body ?? {};

        if (!Array.isArray(intervals)) {
            return res.status(400).json({
                message: "Intervals must be an array"
            });
        }

        const result = await replaceBusinessHours(
            locationId.toLowerCase(),
            Number(dayOfWeek),
            intervals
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
    fetchBusinessHours,
    fetchWeeklyBusinessHours,
    updateBusinessHours
};
