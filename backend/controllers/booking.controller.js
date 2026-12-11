import {
    createBooking,
    getAllBookings,
    getBookingById,
    updateBooking,
    deleteBooking
} from "../services/booking.service.js";

const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const bookingStatuses = [
    "pending",
    "confirmed",
    "cancelled",
    "completed"
];

const timestampRegex =
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

const allowedUpdateFields = [
    "customerId",
    "serviceId",
    "staffId",
    "locationId",
    "startTime",
    "status"
];

// ==========================================
// CREATE BOOKING
// ==========================================

async function createBookingController(req, res, next) {
    try {
        const {
            customerId,
            serviceId,
            staffId,
            locationId,
            startTime,
            status
        } = req.body ?? {};

        // 1. Validate UUIDs
        const identifiers = [
            customerId,
            serviceId,
            staffId,
            locationId
        ];

        if (
            !identifiers.every(
                id => typeof id === "string" &&
                    uuidRegex.test(id)
            )
        ) {
            return res.status(400).json({
                message: "Invalid customer, service, staff or location ID"
            });
        }

        // 2. Validate timestamp and explicit timezone
        if (
            typeof startTime !== "string" ||
            !timestampRegex.test(startTime)
        ) {
            return res.status(400).json({
                message: "Provide a valid ISO start timestamp with an explicit timezone"
            });
        }

        const start = new Date(startTime);

        if (Number.isNaN(start.getTime())) {
            return res.status(400).json({
                message: "Invalid booking start time"
            });
        }

        // 3. Validate actual calendar date
        const datePart = startTime.slice(0, 10);

        const calendarDate = new Date(
            `${datePart}T00:00:00.000Z`
        );

        if (
            Number.isNaN(calendarDate.getTime()) ||
            calendarDate.toISOString().slice(0, 10) !== datePart
        ) {
            return res.status(400).json({
                message: "Invalid calendar date"
            });
        }

        // 4. Prevent bookings in the past
        if (start.getTime() <= Date.now()) {
            return res.status(400).json({
                message: "Booking start time must be in the future"
            });
        }

        // 5. Validate initial booking status
        const allowedInitialStatuses = [
            "pending",
            "confirmed"
        ];

        if (!allowedInitialStatuses.includes(status)) {
            return res.status(400).json({
                message: "Invalid initial booking status",
                allowedStatuses: allowedInitialStatuses
            });
        }

        // 6. Create booking
        // Duration, end time, price and buffer are
        // determined by the booking service.
        const result = await createBooking({
            customerId: customerId.toLowerCase(),
            serviceId: serviceId.toLowerCase(),
            staffId: staffId.toLowerCase(),
            locationId: locationId.toLowerCase(),
            startTime: start.toISOString(),
            status
        });

        // 7. Handle service-layer errors
        if (result.error) {
            return res.status(result.statusCode).json({
                message: result.error
            });
        }

        // 8. Return created booking
        return res.status(201).json({
            message: "Booking created successfully",
            data: result.data
        });

    } catch (error) {
        next(error);
    }
}

// ==========================================
// GET ALL BOOKINGS
// ==========================================

async function getAllBookingsController(req, res, next) {
    try {
        const bookings = await getAllBookings();

        return res.status(200).json({
            data: bookings
        });

    } catch (error) {
        next(error);
    }
}

// ==========================================
// GET BOOKING BY ID
// ==========================================

async function getBookingByIdController(req, res, next) {
    try {
        const { bookingId } = req.params;

        // 1. Validate UUID
        if (!uuidRegex.test(bookingId)) {
            return res.status(400).json({
                error: "Invalid booking ID"
            });
        }

        // 2. Fetch booking
        const booking = await getBookingById(bookingId);

        // 3. Check whether booking exists
        if (!booking) {
            return res.status(404).json({
                error: "Booking not found"
            });
        }

        // 4. Return booking
        return res.status(200).json({
            data: booking
        });

    } catch (error) {
        next(error);
    }
}

// ==========================================
// UPDATE BOOKING
// ==========================================

const updateBookingController = async (req, res, next) => {
    try {
        const { bookingId } = req.params;

        // 1. Validate booking ID
        if (!uuidRegex.test(bookingId)) {
            return res.status(400).json({
                message: "Invalid booking ID"
            });
        }

        // 2. Validate request body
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

        // 3. Retrieve supplied fields
        const suppliedFields = Object.keys(body);

        // 4. Reject empty update requests
        if (suppliedFields.length === 0) {
            return res.status(400).json({
                message: "No fields provided for update"
            });
        }

        // 5. Identify unsupported fields
        const unsupportedFields = suppliedFields.filter(
            field => !allowedUpdateFields.includes(field)
        );

        // 6. Reject unsupported fields
        if (unsupportedFields.length > 0) {
            return res.status(400).json({
                message: "Unsupported booking update fields",
                unsupportedFields,
                allowedFields: allowedUpdateFields
            });
        }

        // 7. Extract supported fields
        const {
            customerId,
            serviceId,
            staffId,
            locationId,
            startTime,
            status
        } = body;

        // 8. Validate supplied identifiers
        const identifiers = [
            customerId,
            serviceId,
            staffId,
            locationId
        ];

        const invalidIdentifier = identifiers.some(
            id =>
                id !== undefined &&
                (
                    typeof id !== "string" ||
                    !uuidRegex.test(id)
                )
        );

        if (invalidIdentifier) {
            return res.status(400).json({
                message: "Invalid customer, service, staff or location ID"
            });
        }

        // 9. Validate supplied start timestamp
        if (
            startTime !== undefined &&
            (
                typeof startTime !== "string" ||
                !timestampRegex.test(startTime)
            )
        ) {
            return res.status(400).json({
                message: "Provide a valid ISO start timestamp with an explicit timezone"
            });
        }

        // 10. Validate supplied status
        if (
            status !== undefined &&
            !bookingStatuses.includes(status)
        ) {
            return res.status(400).json({
                message: "Invalid booking status",
                allowedStatuses: bookingStatuses
            });
        }

        // 11. Update booking
        // End time, price, duration and buffer
        // are controlled by the booking service.
        const result = await updateBooking(bookingId, {
            customerId,
            serviceId,
            staffId,
            locationId,
            startTime,
            status
        });

        // 12. Handle service-layer errors
        if (result.error) {
            return res.status(result.statusCode).json({
                message: result.error
            });
        }

        // 13. Return updated booking
        return res.status(200).json({
            message: "Booking updated successfully",
            data: result.data
        });

    } catch (error) {
        next(error);
    }
};

// ==========================================
// DELETE BOOKING
// ==========================================

const deleteBookingController = async (req, res, next) => {
    try {
        const { bookingId } = req.params;

        if (!uuidRegex.test(bookingId)) {
            return res.status(400).json({
                message: "Invalid booking ID"
            });
        }

        const deletedBooking = await deleteBooking(bookingId);

        if (!deletedBooking) {
            return res.status(404).json({
                message: "Booking not found"
            });
        }

        return res.status(200).json({
            message: "Booking deleted successfully",
            data: deletedBooking
        });

    } catch (error) {
        next(error);
    }
};

// ==========================================
// EXPORTS
// ==========================================

export {
    createBookingController,
    getAllBookingsController,
    getBookingByIdController,
    updateBookingController,
    deleteBookingController
};