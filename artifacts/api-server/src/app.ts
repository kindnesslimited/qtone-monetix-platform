import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import { clerkMiddleware } from "@clerk/express";
import { publishableKeyFromHost } from "@clerk/shared/keys";
import {
  CLERK_PROXY_PATH,
  clerkProxyMiddleware,
  getClerkProxyHost,
} from "./middlewares/clerkProxyMiddleware";
import router from "./routes";
import { logger } from "./lib/logger";
import { monetixStripeWebhook } from "./lib/monetix-stripe-webhook";
import { receiveMonetixWhatsAppWebhook, verifyMonetixWhatsAppWebhook } from "./lib/monetix-whatsapp-webhook";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());
app.use(cors({ credentials: true, origin: true }));
app.post("/api/monetix/card/webhook", express.raw({ type: "application/json", limit: "1mb" }), monetixStripeWebhook);
// Independent Meta app callback. Preserve the legacy QTONE/B&B callback below.
app.get("/api/monetix/whatsapp/webhook", verifyMonetixWhatsAppWebhook);
app.post("/api/monetix/whatsapp/webhook", express.raw({ type: "application/json", limit: "1mb" }), receiveMonetixWhatsAppWebhook);
app.use(
  "/api/qtone/connections/instagram/callback",
  express.raw({ type: "application/json", limit: "1mb" }),
);
app.use(
  "/api/qtone/connections/whatsapp/callback",
  express.raw({ type: "application/json", limit: "1mb" }),
);
app.use(
  "/api/qtone/connections/managed-meta-account/callback",
  express.raw({ type: "application/json", limit: "1mb" }),
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(
  clerkMiddleware((req) => ({
    publishableKey: publishableKeyFromHost(
      getClerkProxyHost(req) ?? "",
      process.env.CLERK_PUBLISHABLE_KEY,
    ),
  })),
);

app.use("/api", router);

export default app;
