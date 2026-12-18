/**
 * Dump & decrypt & patch 3.x AES: the toolkit for the 3.x cameras whose bootloader and slots are AES
 * ciphertext (core's profiles/aes.ts decides the family). The tab holds only its two links and uses no
 * camera, like Decrypt File/Slot.
 */

import type { ReactElement } from 'react';
import { ExternalLink } from 'lucide-react';
import { AES_TOOLKIT_LINKS } from '@seek-fw/core';
import { Prose } from '@/components/Prose';
import { Section } from '@/components/Section';
import { t } from '@/i18n';
import { ROUTE_LABEL } from '@/lib/routing';

export function AesView(): ReactElement {
  return (
    <Section id="aes-links" title={ROUTE_LABEL.aes} icon={<ExternalLink />}>
      <Prose>
        <ul>
          <li>
            GitHub:{' '}
            <a href={AES_TOOLKIT_LINKS.github} target="_blank" rel="noreferrer">
              {AES_TOOLKIT_LINKS.github}
            </a>
          </li>
          <li>
            {t('app:aes.website')}:{' '}
            <a href={AES_TOOLKIT_LINKS.website} target="_blank" rel="noreferrer">
              {AES_TOOLKIT_LINKS.website}
            </a>
          </li>
        </ul>
      </Prose>
    </Section>
  );
}
