// [tahashika] はじめての人向けの体験で使う、練習用のテーマとお手本（上流には無い追加）
import express from "express";
import { getTutorial } from "../services/tutorial.js";

const router = express.Router();

router.get("/", async (req, res) => {
  try {
    res.json(await getTutorial());
  } catch (error) {
    console.error("[Tutorial] error:", error);
    res.status(500).json({ message: "チュートリアルの準備ができませんでした" });
  }
});

export default router;
