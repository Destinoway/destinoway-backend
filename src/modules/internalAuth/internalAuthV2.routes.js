import express from "express";
import { requireActorValidationService } from "../../middleware/actorValidationServiceAuth.middleware.js";
import {
  validateActorToken,
  validateActorValidationRequest,
} from "./internalAuthV2.controller.js";

const router = express.Router();

router.post(
  "/validate-token",
  validateActorValidationRequest,
  requireActorValidationService,
  validateActorToken,
);

export default router;
