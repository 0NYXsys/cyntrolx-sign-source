-- CyntrolX Sign: OIDC tenant provisioning (packages/lib/server-only/oidc-tenant).

-- CreateTable
CREATE TABLE "OidcTenant" (
    "tenant" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "organisationId" TEXT NOT NULL,
    "teamId" INTEGER,

    CONSTRAINT "OidcTenant_pkey" PRIMARY KEY ("tenant")
);

-- CreateIndex
CREATE UNIQUE INDEX "OidcTenant_organisationId_key" ON "OidcTenant"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "OidcTenant_teamId_key" ON "OidcTenant"("teamId");

-- AddForeignKey
ALTER TABLE "OidcTenant" ADD CONSTRAINT "OidcTenant_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OidcTenant" ADD CONSTRAINT "OidcTenant_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;
