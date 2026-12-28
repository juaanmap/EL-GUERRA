// src/utils/validation.js
import { getScheduleError } from './schedule.js';

export function isValidPhone(phone) {
  return /^\+?\d{9,15}$/.test(String(phone || '').replace(/\s+/g, ''));
}

export function cleanPhone(phone) {
  return String(phone || '').replace(/\s+/g, '');
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

export function validateBookingForm(data) {
  const errors = {};

  if (!data.phone || !isValidPhone(data.phone)) {
    errors.phone = 'Teléfono inválido (9-15 dígitos)';
  }
  if (!data.name || data.name.trim().length === 0) {
    errors.name = 'Nombre requerido';
  }
  if (!data.time) {
    errors.time = 'Hora requerida';
  } else if (data.fecha && data.turno) {
    const reason = getScheduleError(data.fecha, data.turno, data.time);
    if (reason) errors.time = reason;
  }
  if (!data.pax || data.pax < 1 || data.pax > 200) {
    errors.pax = 'Comensales entre 1 y 200';
  }
  if (!data.zone) {
    errors.zone = 'Zona requerida';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors
  };
}