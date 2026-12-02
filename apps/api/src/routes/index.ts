import { Router } from "express";
import userRoutes from "../modules/users/user.routes";
import authRoutes from "../modules/auth/auth.routes";
import organizationRoutes from "../modules/organizations/organization.routes";
import paymentRoutes from "../modules/payments/payment.routes";
import eventRoutes from "../modules/events/event.routes";
import uploadRoutes from "../modules/uploads/upload.routes";

const router = Router();

router.use("/user", userRoutes);
router.use("/auth", authRoutes);
router.use("/organizations", organizationRoutes);
router.use("/payment", paymentRoutes);
router.use("/events", eventRoutes);
router.use("/uploads", uploadRoutes);

export default router;
