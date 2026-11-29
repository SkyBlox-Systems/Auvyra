import { describe, expect, it } from "vitest";
import { badAddressResponse, readableAddress } from "./readable-address";

describe("reading an address", () => {
  it("leaves an ordinary address alone", () => {
    expect(readableAddress("/news/new-transmitter-online")).toBe("/news/new-transmitter-online");
    expect(readableAddress("/")).toBe("/");
  });

  it("reads one with spaces or accents in it", () => {
    expect(readableAddress("/news/caf%C3%A9%20night")).toBe("/news/café night");
    expect(readableAddress("/%64ashboard/users")).toBe("/dashboard/users");
  });

  it("gives nothing for one that can't be read", () => {
    for (const bad of ["/news/%ff", "/%", "/shows/%E0%A4%A/calendar.ics", "/media/%zz", "/p/100%", "/%c3%28"]) expect(readableAddress(bad), bad).toBeNull();
  });
});

describe("badAddressResponse", () => {
  it("is a styled page that says the address is wrong, sent as a 400 that nothing caches", async () => {
    const response = badAddressResponse("/home");
    expect(response.status).toBe(400);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.text();
    expect(body).toContain("That address isn't valid.");
    expect(body).toContain('href="/home"');
    expect(body).toContain('name="robots" content="noindex"');
  });
});
