
import express from "express";
import {
    createStaffController, getStaffByLocationController, getStaffByIdController, updateStaffController, deleteStaffController
} from "../controllers/staff.controller.js";
import { fetchStaffAvailability, fetchBookableSlots } from "../controllers/staffAvailability.controller.js";

import {
    fetchWeeklyStaffRules,
    updateWeeklyStaffRules
} from "../controllers/staffAvailabilityRules.controller.js";

import {
    fetchStaffExceptions,
    addStaffException,
    modifyStaffException,
    removeStaffException
} from "../controllers/staffExceptions.controller.js";

const router = express.Router({ mergeParams: true });

router.post("/", createStaffController);
router.get("/", getStaffByLocationController);
router.get("/:staffId", getStaffByIdController);
router.patch("/:staffId", updateStaffController);
router.delete("/:staffId", deleteStaffController);
router.get("/:staffId/availability",fetchStaffAvailability);
router.get("/:staffId/slots",fetchBookableSlots);
router.get("/:staffId/availability/rules",fetchWeeklyStaffRules);
router.put("/:staffId/availability/rules",updateWeeklyStaffRules);
router.get("/:staffId/exceptions",fetchStaffExceptions);
router.post("/:staffId/exceptions",addStaffException);
router.patch("/:staffId/exceptions/:exceptionId",modifyStaffException);
router.delete("/:staffId/exceptions/:exceptionId",removeStaffException);

export default router;
