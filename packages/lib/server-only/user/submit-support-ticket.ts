import { AppError, AppErrorCode } from '../../errors/app-error';

type SubmitSupportTicketOptions = {
  subject: string;
  message: string;
  userId: number;
  organisationId: string;
  teamId?: number | null;
};

/**
 * CyntrolX Sign has no support desk integration; support is by e-mail (`SUPPORT_EMAIL`).
 * Upstream sent the ticket, with the user's name and e-mail, to Plain (core-api.uk.plain.com)
 * even when `NEXT_PRIVATE_PLAIN_API_KEY` was unset, for any signed-in user calling the route.
 */
export const submitSupportTicket = (_options: SubmitSupportTicketOptions): Promise<never> => {
  return Promise.reject(
    new AppError(AppErrorCode.NOT_SETUP, {
      message: 'Support tickets are not available. Write to the support e-mail address instead.',
    }),
  );
};
