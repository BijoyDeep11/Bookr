import express from "express";
import { createLocationController, getLocationsController, getLocationByIdController, updateLocationController, deleteLocationController } from "../controllers/location.controller.js";
import staffRouter from "./staff.routes.js";
import {
    fetchBusinessHours,
    fetchWeeklyBusinessHours,
    updateBusinessHours
} from "../controllers/businessHours.controller.js";
const router = express.Router({ mergeParams: true });

router.post("/", createLocationController);
router.get("/", getLocationsController);
router.get("/:locationId", getLocationByIdController);
router.patch("/:locationId", updateLocationController);
router.delete("/:locationId", deleteLocationController);
// Business hours management
router.get(
    "/:locationId/business-hours",
    fetchBusinessHours
);

router.get(
    "/:locationId/business-hours/weekly",
    fetchWeeklyBusinessHours
);

router.put(
    "/:locationId/business-hours/:dayOfWeek",
    updateBusinessHours
);

router.use("/:locationId/staff", staffRouter);

export default router;