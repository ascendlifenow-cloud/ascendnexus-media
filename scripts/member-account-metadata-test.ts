import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const compile = (source: string) => ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022,
} }).outputText;
const source = read("src/pages/MemberAccountPages.tsx");
assert.doesNotMatch(source, /import.*(?:RouteMetadata|PublicPageMetadata|usePublicMetadata)/);
const exports: any = {};
const jsx = (type: any, props: any) => ({ type, props });
vm.runInNewContext(compile(source), { exports, URLSearchParams, require(name: string) {
  if (name === "react") return { useState: (value: any) => [value, () => {}], useEffect: () => {}, useMemo: (fn: any) => fn() };
  if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
  if (name === "react-router-dom") return { useNavigate: () => () => {}, useSearchParams: () => [new URLSearchParams("token=private-fixture-token&verificationToken=private-fixture-token")] };
  if (name.includes("SEOHead")) return { SEOHead: "SEOHead" };
  if (name.includes("StructuredDataHead")) return { StructuredDataHead: "StructuredDataHead" };
  return new Proxy({}, { get: (_target, key) => String(key) });
} });
const flatten = (node: any): any[] => {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(flatten);
  if (typeof node.type === "function") return flatten(node.type(node.props));
  return [node, ...flatten(node.props?.children)];
};
const pages = ["PublicMemberLoginPage", "PublicRegistrationReadinessPage", "VerifyEmailPage", "ForgotPasswordPage", "ResetPasswordPage", "LogoutPage", "AccountPage"];
for (const page of pages) {
  const nodes = flatten(exports[page]({}));
  const heads = nodes.filter(node => node.type === "SEOHead");
  assert.equal(heads.length, 1, `${page} must have exactly one metadata owner`);
  assert.equal(heads[0].props.metadata.noIndex, true);
  assert.ok(heads[0].props.metadata.title);
  assert.doesNotMatch(JSON.stringify(heads[0].props), /private-fixture-token|Page Not Found/);
  assert.equal(heads[0].props.metadata.canonicalPath, undefined);
  assert.ok(nodes.some(node => node.type === "StructuredDataHead" && node.props.data === undefined), "Account entry clears prior public structured data");
}

const hookExports: any = {};
const tags = new Map<string, any>();
const document = { title: "Old public song" };
vm.runInNewContext(compile(read("src/hooks/useSeoMetadata.ts")), { exports: hookExports, document, require(name: string) {
  if (name === "react") return { useMemo: (fn: any) => fn(), useEffect: (fn: any) => fn() };
  if (name.includes("siteSeoDefaults")) return { siteSeoDefaults: { basePath: "" } };
  if (name.includes("seoMetadata")) return { buildDefaultSeoMetadata: (metadata: any) => metadata };
  if (name.includes("headTags")) return {
    upsertMetaTag: (selector: string, values: any) => tags.set(selector, values),
    upsertLinkTag: (selector: string, values: any) => tags.set(selector, values),
    removeHeadElement: (selector: string) => tags.delete(selector),
  };
  throw new Error(`Unexpected dependency: ${name}`);
} });
hookExports.useSeoMetadata({ title: "Public song", description: "Public description", canonicalPath: "/songs/public", keywords: ["public"], noIndex: false });
assert.equal(tags.get('link[rel="canonical"]').href, "/songs/public");
hookExports.useSeoMetadata({ title: "Sign in to Ascend Nexus Media", description: "Member access", noIndex: true });
assert.equal(document.title, "Sign in to Ascend Nexus Media");
assert.equal(tags.get('meta[name="robots"]').content, "noindex,nofollow");
assert.equal(tags.has('link[rel="canonical"]'), false);
assert.equal(tags.has('meta[name="keywords"]'), false);
hookExports.useSeoMetadata({ title: "Public song", canonicalPath: "/songs/public", noIndex: false });
assert.equal(tags.get('meta[name="robots"]').content, "index,follow");
assert.equal(tags.get('link[rel="canonical"]').href, "/songs/public");
console.log("Account metadata passed: seven local metadata owners, noindex, token exclusion, structured-data clearing and canonical/keyword transitions. Isolated component/hook checks, not signed-in acceptance.");
