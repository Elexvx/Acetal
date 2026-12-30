import test from "node:test";
import assert from "node:assert/strict";
import { availableNavigation, canAccessSection, canOperateSection, isSection } from "./routes.ts";
import { frontendModuleManifests } from "../modules/catalog.ts";

test("every built-in platform page has an explicit stable access code and unique page-owned operation codes", () => {
  const operationOwners = new Map<string, string>();
  for (const module of frontendModuleManifests) {
    for (const route of module.routes) {
      if (route.permission === null) {
        assert.equal(route.operations, undefined, `${route.id} remains a self-service route`);
        continue;
      }
      assert.equal(route.permission, `platform:${route.id}:access`, `${route.id} has its own access authority`);
      assert.ok(route.accessScope === "global" || route.accessScope === "scoped", `${route.id} declares its access scope`);
      for (const [actionId, code] of Object.entries(route.operations ?? {})) {
        assert.ok(code.startsWith(`platform:${route.id}:`), `${route.id}:${actionId} has a page-owned code`);
        assert.equal(operationOwners.has(code), false, `${code} has one route owner`);
        operationOwners.set(code, route.id);
      }
    }
  }
  assert.ok(operationOwners.has("platform:users:create"));
  assert.equal(operationOwners.has("platform:users:create-user"), false);
});

test("an operation requires both its page access and its own action grant", () => {
  const pageAccess = "platform:users:access";
  const create = "platform:users:create";

  assert.equal(canOperateSection("users", "create", [pageAccess], ["directory"], [pageAccess]), false);
  assert.equal(canOperateSection("users", "create", [create], ["directory"], [pageAccess, create]), false);
  assert.equal(canOperateSection("users", "create", [pageAccess], ["directory"], [pageAccess]), false);
  assert.equal(canOperateSection("users", "create", [pageAccess, create], ["directory"], [pageAccess]), true);
  assert.equal(canOperateSection("users", "create", [pageAccess], ["directory"], [pageAccess, "platform:roles:create"]), false);
});

test("target-scoped actions use effective grants while global actions require global grants", () => {
  const access = "platform:users:access";
  const update = "platform:users:update";
  assert.equal(canOperateSection("users", "update", [access, update], ["directory"], [access]), true);
  assert.equal(canOperateSection("users", "create", [access, "platform:users:create"], ["directory"], [access]), true);
  assert.equal(canOperateSection("users", "assignRoles", [access, "platform:users:assign-roles"], ["directory"], [access]), true);
});

test("page access uses the catalog's explicit global or caller-scoped authority scope", () => {
  assert.equal(canAccessSection("users", ["platform:users:access"], ["directory"], []), true);
  assert.equal(canAccessSection("users", [], ["directory"], ["platform:users:access"]), false);
  assert.equal(canOperateSection("users", "onlineUsers", ["platform:users:access", "platform:users:online-users"], ["directory"], []), false);
  assert.equal(canOperateSection("users", "onlineUsers", ["platform:users:access"], ["directory"], ["platform:users:online-users"]), true);
});

test("page access controls navigation separately from action grants", () => {
  const actionOnly = availableNavigation(["platform:users:create"], ["directory"], ["platform:users:create"])
    .flatMap(({ pages }) => pages.map(({ id }) => id));
  assert.equal(actionOnly.includes("users"), false);

  const usersOnly = availableNavigation(["platform:users:access"], ["directory"], ["platform:users:access"])
    .flatMap(({ pages }) => pages.map(({ id }) => id));
  assert.equal(usersOnly.includes("users"), true);
  assert.equal(isSection("online-users"), false);
  assert.equal(canOperateSection("users", "onlineUsers", ["platform:users:access"], ["directory"], ["platform:users:access"]), false);
});

test("optional marketplace plugins are not statically bundled into host sections", () => {
  for (const externalRoute of ["feedback", "localization", "sensitive-words", "smtp", "sms", "ai-console"]) {
    assert.equal(isSection(externalRoute), false, `${externalRoute} should load dynamically from plugin marketplace`);
  }
});

test("site settings tabs are controlled as operations under branding rather than separate routes", () => {
  const settings = frontendModuleManifests.find(({ id }) => id === "site-console");
  assert.ok(settings);
  assert.deepEqual(settings.routes.map(({ id }) => id), ["branding"]);
  assert.equal(canOperateSection("branding", "watermarkAccess", ["platform:branding:access", "platform:branding:watermark-access"], ["site-console"], ["platform:branding:access", "platform:branding:watermark-access"]), true);
  assert.equal(canOperateSection("branding", "watermarkAccess", ["platform:branding:access"], ["site-console"], ["platform:branding:access"]), false);
});

test("built-in directory module remains accessible with matching authority grants", () => {
  const grants = ["platform:users:access", "platform:users:create", "platform:users:online-users"];
  assert.equal(canAccessSection("users", grants, [], grants), true);
  assert.equal(canOperateSection("users", "onlineUsers", grants, [], grants), true);
  assert.equal(canOperateSection("users", "create", grants, [], grants), true);
  assert.equal(availableNavigation(grants, [], grants).some(({ pages }) => pages.some(({ id }) => id === "users")), true);
});
