import express from "express";
import { getWorldState } from "../controllers/vrcController.js";

const router = express.Router();

// VRChat ワールドからポーリングされる公開・読み取り専用エンドポイント
router.get("/world-state", getWorldState);

export default router;
