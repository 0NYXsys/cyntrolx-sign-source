import type { User } from '@prisma/client';
import { Role } from '@prisma/client';

import { env } from '../utils/env';

/**
 * CyntrolX Sign access model: only CyntrolX platform administrators (instance
 * role ADMIN, synced from the console's `cx_platform_admin` claim at every OIDC
 * sign-in) author and send documents. Every other signed-in user may only act
 * as a recipient: see the documents sent to them, sign, approve or view them,
 * download their copies and manage their own profile.
 *
 * The rule is enforced on the server (tRPC, API tokens, presign tokens, file
 * upload, AI routes, the authenticated route tree). The lists below are the
 * single source for the tRPC part. Anything not named in
 * `NON_ADMIN_TRPC_PROCEDURES` is refused for a signed-in non-admin, so a new
 * upstream procedure stays closed until someone reviews and classifies it
 * (packages/trpc/server/cyntrolx-access.test.ts fails until then).
 *
 * Anonymous callers are not affected: recipients who sign through a token
 * link without an account keep the upstream behaviour.
 */

/**
 * `CYNTROLX_SIGN_ADMIN_ONLY_AUTHORING=false` switches the restriction off. It
 * exists for the upstream regression suites, whose fixtures author documents
 * as ordinary users. Production leaves it unset (on).
 */
export const IS_ADMIN_ONLY_AUTHORING_ENABLED = () => {
  if (typeof window !== 'undefined') {
    return env('NEXT_PUBLIC_CYNTROLX_ADMIN_ONLY_AUTHORING') !== 'false';
  }

  return process.env.CYNTROLX_SIGN_ADMIN_ONLY_AUTHORING !== 'false';
};

export const ADMIN_ONLY_MESSAGE =
  'Only CyntrolX administrators can do this. Documents are sent to you by CyntrolX; you can sign them from your inbox.';

/** The console sets this boolean ID-token claim; only `true` grants the instance ADMIN role. */
export const PLATFORM_ADMIN_CLAIM = 'cx_platform_admin';

export const isRecipientOnlyUser = (user: Pick<User, 'roles'>) =>
  IS_ADMIN_ONLY_AUTHORING_ENABLED() && !user.roles.includes(Role.ADMIN);

/**
 * tRPC procedures a signed-in non-admin may call, with the reason. Everything
 * else in the app router is admin-only (`ADMIN_ONLY_TRPC_PROCEDURES`).
 */
export const NON_ADMIN_TRPC_PROCEDURES: Readonly<Record<string, string>> = {
  // Signing as a recipient. All of these are authorised by the recipient token
  // (or the recipient's own account), never by team membership.
  'envelope.field.sign': 'recipient: sign a field',
  'envelope.signingStatus': 'recipient: completion page status',
  'envelope.item.getManyByToken': 'recipient: document files by token (view, download own copy)',
  'envelope.attachment.find': 'recipient: attachments of a document sent to them',
  'envelope.recipient.report': 'recipient: report a suspicious document',
  'field.signFieldWithToken': 'recipient: sign a field (v1 signing page)',
  'field.removeSignedFieldWithToken': 'recipient: clear a signed field before completing',
  'recipient.completeDocumentWithToken': 'recipient: complete signing or approval',
  'recipient.rejectDocumentWithToken': 'recipient: reject a document',
  'document.accessAuth.request2FAEmail': 'recipient: e-mail code for document access auth',
  'document.share': 'recipient: share card of their own signature on the completion page',
  'enterprise.csc.signEnvelope': 'recipient: remote (CSC) signing transport',
  'embeddingPresign.getMultiSignDocument': 'recipient: embedded multi-sign by recipient tokens',
  'embeddingPresign.persistEmbedSignature': 'recipient: keep the drawn signature in an embedded signing session',
  'template.createDocumentFromDirectTemplate': 'recipient: sign through a direct link an admin published',
  'auth.getAuthMethods': 'recipient: re-authentication methods required to sign',

  // Inbox of documents sent to the user.
  'document.inbox.find': 'inbox: documents where the user is a recipient',
  'document.inbox.getCount': 'inbox: unread count',

  // The user's own account.
  'profile.updateProfile': 'own profile: name and saved signature',
  'profile.setProfileImage': 'own profile: avatar',
  'profile.findUserSecurityAuditLogs': 'own account: security activity',
  'auth.passkey.find': 'own account: passkeys (also used for signing re-authentication)',
  'auth.passkey.create': 'own account: register a passkey',
  'auth.passkey.createRegistrationOptions': 'own account: register a passkey',
  'auth.passkey.createAuthenticationOptions': 'recipient: passkey re-authentication to sign',
  'auth.passkey.update': 'own account: rename a passkey',
  'auth.passkey.delete': 'own account: remove a passkey',
  'organisation.internal.getOrganisationSession': 'session shell: read own memberships (read-only)',
};

/**
 * Every other procedure of the app router, named explicitly so that the
 * classification test notices procedures added upstream.
 */
export const ADMIN_ONLY_TRPC_PROCEDURES: readonly string[] = [
  // Instance administration (already behind adminProcedure).
  'admin.organisation.find',
  'admin.organisation.get',
  'admin.organisation.create',
  'admin.organisation.update',
  'admin.organisation.delete',
  'admin.organisation.subscription.swap',
  'admin.organisation.subscription.sync',
  'admin.organisation.stats.find',
  'admin.organisation.stats.reset',
  'admin.organisationMember.promoteToOwner',
  'admin.organisationMember.updateRole',
  'admin.organisationMember.delete',
  'admin.claims.find',
  'admin.claims.create',
  'admin.claims.update',
  'admin.claims.delete',
  'admin.stripe.createCustomer',
  'admin.license.resync',
  'admin.user.get',
  'admin.user.create',
  'admin.user.update',
  'admin.user.delete',
  'admin.user.enable',
  'admin.user.disable',
  'admin.user.resetTwoFactor',
  'admin.user.findTeams',
  'admin.document.find',
  'admin.document.findUnsealed',
  'admin.document.delete',
  'admin.document.reseal',
  'admin.document.findJobs',
  'admin.document.findAuditLogs',
  'admin.document.downloadAuditLogs',
  'admin.recipient.update',
  'admin.recipient.delete',
  'admin.emailDomain.find',
  'admin.emailDomain.get',
  'admin.emailDomain.reregister',
  'admin.emailTransport.find',
  'admin.emailTransport.create',
  'admin.emailTransport.update',
  'admin.emailTransport.delete',
  'admin.emailTransport.sendTest',
  'admin.team.get',
  'admin.teamMember.delete',
  'admin.search',
  'admin.updateSiteSetting',

  // API tokens.
  'apiToken.create',
  'apiToken.getMany',
  'apiToken.delete',

  // Sign-in with a passkey (sign-in is OIDC only; a signed-in user never needs it).
  'auth.passkey.createSigninOptions',

  // Own account changes that reach beyond the profile.
  'profile.deleteAccount',
  'profile.submitSupportTicket',

  // Documents (v1 document routes).
  'document.get',
  'document.getMany',
  'document.find',
  'document.create',
  'document.update',
  'document.delete',
  'document.duplicate',
  'document.downloadCertificate',
  'document.distribute',
  'document.redistribute',
  'document.search',
  'document.download',
  'document.downloadBeta',
  'document.createDocumentTemporary',
  'document.getDocumentByToken',
  'document.findDocumentsInternal',
  'document.auditLog.find',
  'document.auditLog.download',
  'document.attachment.create',
  'document.attachment.update',
  'document.attachment.delete',
  'document.attachment.find',

  // Envelopes (documents and templates, v2 routes).
  'envelope.attachment.create',
  'envelope.attachment.update',
  'envelope.attachment.delete',
  'envelope.item.getMany',
  'envelope.item.createMany',
  'envelope.item.updateMany',
  'envelope.item.delete',
  'envelope.item.download',
  'envelope.item.replacePdf',
  'envelope.recipient.get',
  'envelope.recipient.createMany',
  'envelope.recipient.updateMany',
  'envelope.recipient.delete',
  'envelope.recipient.set',
  'envelope.recipient.rejectOnBehalfOf',
  'envelope.field.get',
  'envelope.field.getSignatures',
  'envelope.field.createMany',
  'envelope.field.updateMany',
  'envelope.field.delete',
  'envelope.field.set',
  'envelope.content.set',
  'envelope.content.uploadImage',
  'envelope.find',
  'envelope.auditLog.find',
  'envelope.auditLog.downloadPdf',
  'envelope.certificate.downloadPdf',
  'envelope.bulk.move',
  'envelope.bulk.delete',
  'envelope.bulk.cancel',
  'envelope.editor.get',
  'envelope.get',
  'envelope.getMany',
  'envelope.create',
  'envelope.use',
  'envelope.update',
  'envelope.delete',
  'envelope.cancel',
  'envelope.duplicate',
  'envelope.saveAsTemplate',
  'envelope.distribute',
  'envelope.redistribute',

  // Fields and recipients on documents and templates (v1 routes).
  'field.getDocumentField',
  'field.createDocumentField',
  'field.createDocumentFields',
  'field.updateDocumentField',
  'field.updateDocumentFields',
  'field.deleteDocumentField',
  'field.setFieldsForDocument',
  'field.createTemplateField',
  'field.getTemplateField',
  'field.createTemplateFields',
  'field.updateTemplateField',
  'field.updateTemplateFields',
  'field.deleteTemplateField',
  'field.setFieldsForTemplate',
  'recipient.suggestions.find',
  'recipient.getDocumentRecipient',
  'recipient.createDocumentRecipient',
  'recipient.createDocumentRecipients',
  'recipient.updateDocumentRecipient',
  'recipient.updateDocumentRecipients',
  'recipient.deleteDocumentRecipient',
  'recipient.setDocumentRecipients',
  'recipient.getTemplateRecipient',
  'recipient.createTemplateRecipient',
  'recipient.createTemplateRecipients',
  'recipient.updateTemplateRecipient',
  'recipient.updateTemplateRecipients',
  'recipient.deleteTemplateRecipient',
  'recipient.setTemplateRecipients',

  // Templates, direct links and bulk send.
  'template.findTemplates',
  'template.findTemplatesInternal',
  'template.findOrganisationTemplates',
  'template.getOrganisationTemplateById',
  'template.getTemplateById',
  'template.getMany',
  'template.search',
  'template.createTemplate',
  'template.createTemplateTemporary',
  'template.updateTemplate',
  'template.duplicateTemplate',
  'template.deleteTemplate',
  'template.createDocumentFromTemplate',
  'template.createTemplateDirectLink',
  'template.deleteTemplateDirectLink',
  'template.toggleTemplateDirectLink',
  'template.uploadBulkSend',

  // Folders.
  'folder.getFolders',
  'folder.findFolders',
  'folder.findFoldersInternal',
  'folder.createFolder',
  'folder.updateFolder',
  'folder.deleteFolder',

  // Embedded authoring (presign tokens are minted from admin API tokens only).
  'embeddingPresign.createEmbeddingPresignToken',
  'embeddingPresign.verifyEmbeddingPresignToken',
  'embeddingPresign.createEmbeddingEnvelope',
  'embeddingPresign.createEmbeddingDocument',
  'embeddingPresign.createEmbeddingTemplate',
  'embeddingPresign.updateEmbeddingEnvelope',
  'embeddingPresign.updateEmbeddingDocument',
  'embeddingPresign.updateEmbeddingTemplate',

  // Webhooks.
  'webhook.calls.find',
  'webhook.calls.resend',
  'webhook.getTeamWebhooks',
  'webhook.getWebhookById',
  'webhook.createWebhook',
  'webhook.deleteWebhook',
  'webhook.editWebhook',
  'webhook.testWebhook',

  // Organisations: settings, branding, members, invites, groups, analytics.
  'organisation.get',
  'organisation.getMany',
  'organisation.getQuotaFlags',
  'organisation.create',
  'organisation.update',
  'organisation.delete',
  'organisation.leave',
  'organisation.analytics.getOverview',
  'organisation.analytics.getDocumentsOverTime',
  'organisation.analytics.getStatusBreakdown',
  'organisation.analytics.getTemplateUsage',
  'organisation.analytics.getTeamActivity',
  'organisation.member.find',
  'organisation.member.update',
  'organisation.member.delete',
  'organisation.member.deleteMany',
  'organisation.member.invite.find',
  'organisation.member.invite.getMany',
  'organisation.member.invite.createMany',
  'organisation.member.invite.deleteMany',
  'organisation.member.invite.resend',
  'organisation.member.invite.accept',
  'organisation.member.invite.decline',
  'organisation.group.find',
  'organisation.group.create',
  'organisation.group.update',
  'organisation.group.delete',
  'organisation.settings.update',
  'organisation.settings.updateBrandingLogo',

  // Teams: settings, branding, members, groups, team e-mail, analytics.
  'team.find',
  'team.get',
  'team.create',
  'team.update',
  'team.delete',
  'team.analytics.getOverview',
  'team.analytics.getDocumentsOverTime',
  'team.analytics.getStatusBreakdown',
  'team.analytics.getTemplateUsage',
  'team.analytics.getMemberActivity',
  'team.member.find',
  'team.member.getMany',
  'team.member.createMany',
  'team.member.update',
  'team.member.delete',
  'team.group.find',
  'team.group.createMany',
  'team.group.update',
  'team.group.delete',
  'team.settings.update',
  'team.settings.updateBrandingLogo',
  'team.email.get',
  'team.email.update',
  'team.email.delete',
  'team.email.verification.send',
  'team.email.verification.resend',
  'team.email.verification.delete',
  'team.email.verification.complete',

  // Enterprise: organisation e-mail, e-mail domains, SSO portal, billing.
  'enterprise.organisation.email.find',
  'enterprise.organisation.email.create',
  'enterprise.organisation.email.update',
  'enterprise.organisation.email.delete',
  'enterprise.organisation.emailDomain.get',
  'enterprise.organisation.emailDomain.find',
  'enterprise.organisation.emailDomain.create',
  'enterprise.organisation.emailDomain.delete',
  'enterprise.organisation.emailDomain.verify',
  'enterprise.organisation.authenticationPortal.get',
  'enterprise.organisation.authenticationPortal.update',
  'enterprise.organisation.authenticationPortal.linkAccount',
  'enterprise.organisation.authenticationPortal.declineLinkAccount',
  'enterprise.billing.plans.get',
  'enterprise.billing.subscription.get',
  'enterprise.billing.subscription.create',
  'enterprise.billing.subscription.manage',
  'enterprise.billing.subscription.sync',
  'enterprise.billing.invoices.get',
];

/**
 * Whether a signed-in user may call a tRPC procedure. Admins and anonymous
 * callers are not decided here (anonymous calls keep the procedure's own auth).
 */
export const isTrpcProcedureAllowedForNonAdmin = (path: string) => Object.hasOwn(NON_ADMIN_TRPC_PROCEDURES, path);

const NON_ADMIN_PAGE_PATHS = ['/inbox', '/settings/profile', '/settings/security'];

/**
 * Pages of the signed-in area a non-admin may open; everything else redirects
 * to the inbox. `basePath` is the configured sub-path (empty at the root).
 */
export const isPagePathAllowedForNonAdmin = (pathname: string, basePath = '') => {
  let path = pathname;

  if (basePath && (path === basePath || path.startsWith(`${basePath}/`))) {
    path = path.slice(basePath.length) || '/';
  }

  path = path.replace(/\.data$/, '').replace(/\/+$/, '') || '/';

  return NON_ADMIN_PAGE_PATHS.some((allowed) => path === allowed || path.startsWith(`${allowed}/`));
};

/**
 * Instance roles after an OIDC sign-in: ADMIN exactly when the console says the
 * user is a CyntrolX platform administrator (`cx_platform_admin === true`). A
 * missing or non-boolean claim counts as false.
 */
export const resolveRolesFromPlatformAdminClaim = (currentRoles: readonly Role[], claims: Record<string, unknown>) => {
  const isPlatformAdmin = claims[PLATFORM_ADMIN_CLAIM] === true;

  const otherRoles = currentRoles.filter((role) => role !== Role.ADMIN && role !== Role.USER);

  const roles: Role[] = isPlatformAdmin ? [Role.USER, Role.ADMIN, ...otherRoles] : [Role.USER, ...otherRoles];

  const wasAdmin = currentRoles.includes(Role.ADMIN);

  return {
    roles,
    isPlatformAdmin,
    change: isPlatformAdmin === wasAdmin ? null : isPlatformAdmin ? ('promoted' as const) : ('demoted' as const),
  };
};
