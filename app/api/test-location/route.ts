import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const headers = request.headers;

  const city = headers.get("x-vercel-ip-city");

  const location = {
    country: headers.get("x-vercel-ip-country"),
    region: headers.get("x-vercel-ip-country-region"),
    city: city ? decodeURIComponent(city) : null,
    latitude: headers.get("x-vercel-ip-latitude"),
    longitude: headers.get("x-vercel-ip-longitude"),
    timezone: headers.get("x-vercel-ip-timezone"),
    postalCode: headers.get("x-vercel-ip-postal-code"),
  };

  return NextResponse.json(
    {
      environment: process.env.VERCEL_ENV ?? "local",
      location,
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}