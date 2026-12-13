import "server-only";
import QRCode from "qrcode";
import { baseUrl } from "./base-url";

export async function lookupQR(code: string) {
  const url = new URL("/", await baseUrl());
  url.hash = "tra-cuu=" + code;
  return QRCode.toDataURL(url.href, { width: 480, margin: 4, errorCorrectionLevel: "M" });
}
