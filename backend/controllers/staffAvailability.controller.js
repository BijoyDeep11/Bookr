
import { getStaffAvailability } from "../services/staffAvailability.service.js";
import { getBookableSlots } from "../services/availabilityEngine.service.js";

const fetchStaffAvailability = async (req, res, next) => {
    try {
        const { staffId } = req.params;
        const { date } = req.query;

        if (!staffId) {
            return res.status(400).json({
                message: "Staff ID is required"
            });
        }

        const isValidDate = (value) => {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
                return false;
            }

            const parsedDate = new Date(`${value}T00:00:00.000Z`);

            return !Number.isNaN(parsedDate.getTime()) &&
                parsedDate.toISOString().slice(0, 10) === value;
        };

        if (!date || !isValidDate(date)) {
            return res.status(400).json({
                message: "A valid date in YYYY-MM-DD format is required"
            });
        }

        const availability = await getStaffAvailability(
            staffId,
            date
        );

        if (!availability) {
            return res.status(404).json({
                message: "Staff member not found"
            });
        }

        return res.status(200).json(availability);

    } catch (error) {
        next(error);
    }
};

const fetchBookableSlots = async (req, res, next) => {
    try {
        const { staffId, locationId } = req.params;
        const { serviceId, date } = req.query;

        // 1. Validate required parameters
        if (!staffId || !serviceId || !date) {
            return res.status(400).json({
                error: "staffId, serviceId and date are required"
            });
        }

        // 2. Validate UUID format
        const uuidRegex =
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

        if (
            typeof serviceId !== "string" ||
            !uuidRegex.test(staffId) ||
            !uuidRegex.test(serviceId) ||
            (locationId && !uuidRegex.test(locationId))
        ) {
            return res.status(400).json({
                error: "Invalid identifier format"
            });
        }

        // 3. Validate date format
        if (
            typeof date !== "string" ||
            !/^\d{4}-\d{2}-\d{2}$/.test(date)
        ) {
            return res.status(400).json({
                error: "Date must be in YYYY-MM-DD format"
            });
        }

        // 4. Validate actual calendar date
        const parsedDate = new Date(
            `${date}T00:00:00.000Z`
        );

        if (
            Number.isNaN(parsedDate.getTime()) ||
            parsedDate.toISOString().slice(0, 10) !== date
        ) {
            return res.status(400).json({
                error: "Invalid calendar date"
            });
        }

        // 5. Retrieve bookable slots
        const result = await getBookableSlots(
            staffId,
            serviceId,
            date
        );

        // 6. Handle service-layer errors
        if (result.error) {
            return res.status(result.statusCode).json({
                error: result.error
            });
        }

        // 7. Validate parent location
        if (
            locationId &&
            result.locationId.toLowerCase() !==
                locationId.toLowerCase()
        ) {
            return res.status(404).json({
                error: "Staff member not found at this location"
            });
        }

        // 8. Return available slots
        return res.status(200).json(result);

    } catch (error) {
        next(error);
    }
};

export {
    fetchStaffAvailability,
    fetchBookableSlots
};