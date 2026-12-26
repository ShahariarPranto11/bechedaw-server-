import express, { type Request, type Response, Router } from "express";

const uploadRouter = Router();

const DATA_URL_IMAGE_RE =
  /^data:image\/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/=]+)$/;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

interface ImgBBResponse {
  success?: boolean;
  data?: {
    url?: string;
    display_url?: string;
  };
  error?: {
    message?: string;
  };
}

uploadRouter.post(
  "/image",
  express.json({ limit: "8mb" }),
  async (req: Request, res: Response): Promise<void> => {
    const apiKey = process.env.IMGBB_API_KEY?.trim();
    if (!apiKey) {
      res.status(500).json({
        success: false,
        message: "Image upload service is not configured on the server.",
      });
      return;
    }

    const body = req.body as { image?: unknown; name?: unknown } | undefined;
    const rawImage = typeof body?.image === "string" ? body.image.trim() : "";

    const match = DATA_URL_IMAGE_RE.exec(rawImage);
    if (!match || !match[2]) {
      res.status(400).json({
        success: false,
        message:
          "Invalid image format. Please upload a PNG, JPG, WEBP, or GIF image.",
      });
      return;
    }

    const base64Data = match[2];
    const byteSize = Buffer.byteLength(base64Data, "base64");
    if (byteSize > MAX_IMAGE_BYTES) {
      res.status(400).json({
        success: false,
        message: "Image size must be 5 MB or less.",
      });
      return;
    }

    const rawName = typeof body?.name === "string" ? body.name.trim() : "";
    const sanitizedName = rawName
      .replace(/\.[^.]+$/, "")
      .replace(/[^a-zA-Z0-9_-]/g, "-")
      .slice(0, 60);

    try {
      const formData = new FormData();
      formData.append("image", base64Data);
      if (sanitizedName) {
        formData.append("name", sanitizedName);
      }

      const upstream = await fetch(
        `https://api.imgbb.com/1/upload?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          body: formData,
        },
      );

      const payload = (await upstream.json()) as ImgBBResponse;
      const url = payload.data?.display_url || payload.data?.url;

      if (!upstream.ok || !payload.success || !url) {
        res.status(502).json({
          success: false,
          message:
            payload.error?.message ||
            "Failed to upload image. Please try again.",
        });
        return;
      }

      res.status(200).json({
        success: true,
        url,
      });
    } catch {
      res.status(502).json({
        success: false,
        message: "Could not reach image upload service. Please try again.",
      });
    }
  },
);

export default uploadRouter;
