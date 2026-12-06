<?php

declare(strict_types=1);

namespace Vistynq\Services;

use PHPMailer\PHPMailer\PHPMailer;
use Vistynq\Config\Config;
use Vistynq\Support\Logger;

/**
 * SMTP outbound mail (dev: Mailpit on SMTP_HOST:SMTP_PORT).
 */
final class MailService implements MailServiceInterface
{
    public function __construct(
        private readonly Config $config,
        private readonly Logger $logger,
    ) {
    }

    public function sendVerificationEmail(string $to, string $token): void
    {
        $link = $this->config->frontendUrl() . '/verify-email?token=' . rawurlencode($token);

        $this->send(
            $to,
            'Подтвердите email — Vistynq',
            sprintf(
                "Здравствуйте!\n\nПодтвердите email, перейдя по ссылке:\n%s\n\nСсылка действует 1 час. Если вы не регистрировались — просто проигнорируйте письмо.\n",
                $link,
            ),
            sprintf(
                '<p>Здравствуйте!</p><p>Подтвердите email: <a href="%s">Подтвердить</a></p><p>Ссылка действует 1 час. Если вы не регистрировались — проигнорируйте письмо.</p>',
                htmlspecialchars($link, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'),
            ),
        );
    }

    /**
     * Письмо на **новый** адрес с токеном purpose=email_change
     * (docs/architecture.md §2: email меняется после POST /auth/verify-email).
     */
    public function sendEmailChangeEmail(string $to, string $token): void
    {
        $link = $this->config->frontendUrl() . '/verify-email?token=' . rawurlencode($token);

        $this->send(
            $to,
            'Подтвердите смену email — Vistynq',
            sprintf(
                "Здравствуйте!\n\nПодтвердите смену email, перейдя по ссылке:\n%s\n\nСсылка действует 1 час. Если вы не запрашивали смену — проигнорируйте письмо.\n",
                $link,
            ),
            sprintf(
                '<p>Здравствуйте!</p><p>Подтвердите смену email: <a href="%s">Подтвердить</a></p><p>Ссылка действует 1 час. Если вы не запрашивали смену — проигнорируйте письмо.</p>',
                htmlspecialchars($link, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'),
            ),
        );
    }

    public function sendPasswordResetEmail(string $to, string $token): void
    {
        $link = $this->config->frontendUrl() . '/reset-password?token=' . rawurlencode($token);

        $this->send(
            $to,
            'Сброс пароля — Vistynq',
            sprintf(
                "Здравствуйте!\n\nДля сброса пароля перейдите по ссылке:\n%s\n\nСсылка действует 1 час. Если вы не запрашивали сброс — проигнорируйте письмо.\n",
                $link,
            ),
            sprintf(
                '<p>Здравствуйте!</p><p>Для сброса пароля перейдите по ссылке: <a href="%s">Сбросить пароль</a></p><p>Ссылка действует 1 час. Если вы не запрашивали сброс — проигнорируйте письмо.</p>',
                htmlspecialchars($link, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'),
            ),
        );
    }

    public function sendAccessInviteEmail(
        string $to,
        string $resourceTitle,
        string $role,
        string $link,
    ): void {
        $roleLabel = self::roleLabel($role);
        $safeTitle = htmlspecialchars($resourceTitle, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $safeLink = htmlspecialchars($link, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');

        $this->send(
            $to,
            'Приглашение в Vistynq',
            sprintf(
                "Здравствуйте!\n\nВас пригласили (%s) к канвасу «%s».\n\nПримите приглашение в дашборде: %s\n",
                $roleLabel,
                $resourceTitle,
                $link,
            ),
            sprintf(
                '<p>Здравствуйте!</p><p>Вас пригласили (%s) к канвасу «%s».</p><p><a href="%s">Открыть дашборд</a></p>',
                $roleLabel,
                $safeTitle,
                $safeLink,
            ),
        );
    }

    private static function roleLabel(string $role): string
    {
        return $role === 'editor' ? 'редактирование' : 'просмотр';
    }

    private function send(string $to, string $subject, string $text, string $html): void
    {
        $mail = new PHPMailer(true);
        $mail->isSMTP();
        $mail->Host = $this->config->smtpHost();
        $mail->Port = $this->config->smtpPort();
        $mail->CharSet = 'UTF-8';
        $mail->Timeout = $this->config->smtpTimeout();

        $encryption = $this->config->smtpEncryption();
        if ($encryption === 'starttls' || $encryption === 'tls') {
            $mail->SMTPSecure = PHPMailer::ENCRYPTION_STARTTLS;
        } elseif ($encryption === 'ssl' || $encryption === 'smtps') {
            $mail->SMTPSecure = PHPMailer::ENCRYPTION_SMTPS;
        }

        if ($this->config->smtpUser() !== '') {
            $mail->SMTPAuth = true;
            $mail->Username = $this->config->smtpUser();
            $mail->Password = $this->config->smtpPass();
        }

        $mail->setFrom($this->config->mailFrom(), 'Vistynq');
        $mail->addAddress($to);
        $mail->Subject = $subject;
        $mail->Body = $html;
        $mail->AltBody = $text;
        $mail->isHTML(true);

        try {
            $mail->send();
        } catch (\Throwable $e) {
            if (!$this->config->isProd()) {
                $this->logger->warning('SMTP send failed (non-prod, ignoring)', [
                    'exception' => $e::class,
                    'error' => $e->getMessage(),
                    'to' => $to,
                ]);

                return;
            }
            throw $e;
        }
    }
}
