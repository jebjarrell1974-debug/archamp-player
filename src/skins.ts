/** Original skins made for ArchAmp, shipped in public/skins (built by tools/make_skins.py). */
export const ORIGINAL_SKINS = [
  { id: "kyber-cypher-v1", name: "Kyber Cypher Omarchy v1", url: "/skins/kyber-cypher-omarchy-v1.wsz", note: "ArchAmp original: void, violet and terminal green" },
  { id: "panda-djs-v1", name: "PANDA DJs v1", url: "/skins/panda-djs-v1.wsz", note: "ArchAmp original for the Professional Adult Nightclub DJ Association" },
];
export const isBuiltinSkin = (id: string) => id === "omarchy" || id === "base" || ORIGINAL_SKINS.some((s) => s.id === id);
