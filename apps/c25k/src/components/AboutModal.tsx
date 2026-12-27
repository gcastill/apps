import { AboutAppModal } from '@running/workout-core';
import React from 'react';
import { COLORS } from '../theme';

interface AboutModalProps {
  visible: boolean;
  onClose: () => void;
}

export const AboutModal: React.FC<AboutModalProps> = ({ visible, onClose }) => (
  <AboutAppModal
    appId="c25k"
    visible={visible}
    onClose={onClose}
    accentColor={COLORS.accent}
  />
);
