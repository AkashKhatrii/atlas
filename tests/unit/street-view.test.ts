import { describe, expect, it } from "vitest";
import { bearingDegrees } from "@/lib/geo";
import { googleEmbedUrl, googleExternalUrl, parseGoogleMetadata } from "@/lib/street-view/google";
import { mapillaryEmbedUrl, mapillaryExternalUrl, pickMapillaryImage } from "@/lib/street-view/mapillary";
import { scoreOverview } from "@/lib/street-view/find-google-client";
import { chooseStreetViewSource, emptyStreetViewReason, sourceLabel } from "@/lib/street-view/resolve";
import { streetViewResultSchema } from "@/lib/street-view/types";

describe("chooseStreetViewSource", () => {
  it("prefers Google when available", () => {
    expect(chooseStreetViewSource({ googleAvailable: true, mapillaryAvailable: true })).toBe("google");
  });

  it("falls back to Mapillary", () => {
    expect(chooseStreetViewSource({ googleAvailable: false, mapillaryAvailable: true })).toBe("mapillary");
  });

  it("returns null when nothing is configured", () => {
    expect(chooseStreetViewSource({ googleAvailable: false, mapillaryAvailable: false })).toBeNull();
  });
});

describe("emptyStreetViewReason", () => {
  it("explains missing configuration without blaming the place", () => {
    expect(emptyStreetViewReason("not_configured")).toMatch(/not configured/i);
  });

  it("explains missing imagery near the place", () => {
    expect(emptyStreetViewReason("none_nearby")).toMatch(/No street-level view near/i);
  });

  it("explains a Google API that is not enabled", () => {
    expect(emptyStreetViewReason("google_api_not_enabled")).toMatch(/Maps JavaScript API/i);
  });

  it("explains a missing overview Photo Sphere", () => {
    expect(emptyStreetViewReason("no_overview")).toMatch(/Photo Sphere/i);
  });
});

describe("scoreOverview", () => {
  it("prefers lookout distance over curb-side panoramas", () => {
    expect(scoreOverview({ distanceM: 250 })).toBeGreaterThan(scoreOverview({ distanceM: 20 }));
    expect(scoreOverview({ distanceM: 500 })).toBeGreaterThan(scoreOverview({ distanceM: 1500 }));
  });
});

describe("sourceLabel", () => {
  it("names each provider for the UI", () => {
    expect(sourceLabel("google")).toBe("Google Street View");
    expect(sourceLabel("mapillary")).toBe("Mapillary");
  });
});

describe("bearingDegrees", () => {
  it("points roughly east from a point to one with greater longitude", () => {
    const heading = bearingDegrees({ lat: 48.2, lng: 16.3 }, { lat: 48.2, lng: 16.4 });
    expect(heading).toBeGreaterThan(70);
    expect(heading).toBeLessThan(110);
  });
});

describe("Google Street View helpers", () => {
  it("builds embed URLs with pano id and heading toward the click", () => {
    const embed = googleEmbedUrl({
      key: "test-key",
      panoId: "abc123",
      lat: 48.2082,
      lng: 16.3738,
      heading: 210.4,
    });
    expect(embed).toContain("https://www.google.com/maps/embed/v1/streetview");
    expect(embed).toContain("pano=abc123");
    expect(embed).toContain("heading=210.4");
    expect(embed).toContain("key=test-key");
    expect(googleExternalUrl({ lat: 48.2082, lng: 16.3738 })).toContain("google.com/maps");
  });

  it("parses pano_id from OK metadata and flags denied keys", () => {
    expect(parseGoogleMetadata({ status: "OK", location: { lat: 1, lng: 2 }, pano_id: "PANO" })).toEqual({
      lat: 1,
      lng: 2,
      panoId: "PANO",
    });
    expect(parseGoogleMetadata({ status: "ZERO_RESULTS" })).toBeNull();
    expect(parseGoogleMetadata({ status: "REQUEST_DENIED", error_message: "not activated" })).toBeNull();
  });
});

describe("Mapillary helpers", () => {
  it("builds embed and app URLs for an image id", () => {
    expect(mapillaryEmbedUrl("1458307941562975")).toContain("map_image_key=1458307941562975");
    expect(mapillaryExternalUrl("1458307941562975")).toContain("/app/?pKey=1458307941562975");
  });

  it("picks the first image id from a Graph response", () => {
    expect(pickMapillaryImage({ data: [{ id: "abc", geometry: { type: "Point", coordinates: [1, 2] } }] })).toEqual({
      imageId: "abc",
      lng: 1,
      lat: 2,
    });
    expect(pickMapillaryImage({ data: [] })).toBeNull();
  });
});

describe("streetViewResultSchema", () => {
  it("accepts google, mapillary and empty shapes", () => {
    expect(
      streetViewResultSchema.parse({
        source: "google",
        embedUrl: "https://www.google.com/maps/embed/v1/streetview?key=x&pano=p",
        externalUrl: "https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=1,2",
        panoId: "PANO",
        camera: { lat: 1, lng: 2 },
        distanceM: 12,
        heading: 90,
      }).source,
    ).toBe("google");
    expect(
      streetViewResultSchema.parse({
        source: "mapillary",
        imageId: "1",
        embedUrl: "https://www.mapillary.com/embed?map_image_key=1",
        externalUrl: "https://www.mapillary.com/app/?pKey=1",
        camera: { lat: 1, lng: 2 },
        distanceM: 5,
      }).source,
    ).toBe("mapillary");
    expect(streetViewResultSchema.parse({ source: null, reason: "none" }).source).toBeNull();
  });
});
