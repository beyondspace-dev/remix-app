declare module "qrcode" {
  export function toDataURL(
    text: string,
    options: {
      errorCorrectionLevel: "M";
      margin: number;
      scale: number;
    },
  ): Promise<string>;
}
