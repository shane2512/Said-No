/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: [
    "@arcadiasystems/morse-sdk",
    "@mysten/walrus",
    "@mysten/seal",
    "@mysten/sui",
  ],
};

export default nextConfig;
