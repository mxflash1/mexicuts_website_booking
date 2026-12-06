// Availability Configuration Utilities
class AvailabilityManager {
  constructor(db = null) {
    this.config = null;
    this.db = db;
  }

  // Load configuration from Firebase or JSON file
  async loadConfig() {
    // Try Firebase first if db is available
    if (this.db) {
      try {
        const doc = await this.db.collection('settings').doc('availability').get();
        if (doc.exists) {
          this.config = doc.data();
          console.log('Loaded config from Firebase:', this.config);
          return this.config;
        }
      } catch (error) {
        console.error('Error loading from Firebase, trying JSON fallback:', error);
      }
    }

    // Fallback to JSON file
    try {
      const response = await fetch('config/availability-config.json');
      this.config = await response.json();
      return this.config;
    } catch (error) {
      console.error('Error loading availability config:', error);
      // Fallback to hardcoded config if everything fails
      return this.getFallbackConfig();
    }
  }

  // Fallback configuration (your current setup)
  getFallbackConfig() {
    return {
      businessHours: {
        Saturday: { enabled: true, startTime: "08:00", endTime: "18:00", slotDuration: 30 },
        Tuesday: { enabled: true, startTime: "15:30", endTime: "16:30", slotDuration: 30 },
        Thursday: { enabled: true, startTime: "15:30", endTime: "16:30", slotDuration: 30 }
      },
      settings: { timeFormat: "12hour" },
      lunchBreak: { enabled: false, startTime: "12:00", endTime: "13:00" },
      blockedDates: {}, // Empty blocked dates for fallback
      blockedTimes: {} // Empty blocked time windows for fallback
    };
  }

  // Date-specific hours take precedence without changing the weekly schedule.
  getHoursForDate(dateStr) {
    const overrides = this.config && this.config.dateOverrides;
    if (overrides && Object.prototype.hasOwnProperty.call(overrides, dateStr)) return overrides[dateStr];
    const dayName = new Date(`${dateStr}T12:00:00`).toLocaleString('en-US', { weekday: 'long' });
    return this.config && this.config.businessHours && this.config.businessHours[dayName];
  }

  // Generate time slots for a specific day
  generateTimeSlots(dayName, dateStr = null) {
    if (!this.config) {
      console.error('Config not loaded');
      return [];
    }

    const dayConfig = dateStr ? this.getHoursForDate(dateStr) : this.config.businessHours[dayName];
    if (!dayConfig || !dayConfig.enabled) {
      return [];
    }

    const slots = [];
    const startTime = this.parseTime(dayConfig.startTime);
    let endTime = this.parseTime(dayConfig.endTime);
    const duration = Number(dayConfig.slotDuration) || 30;

    // Handle midnight (00:00) as end time - treat it as 24:00 (1440 minutes)
    if (endTime === 0 && dayConfig.endTime === '00:00') {
      endTime = 1440; // 24 * 60 = 1440 minutes (midnight of next day)
    }

    let currentTime = startTime;
    while (currentTime < endTime && (!dateStr || !this.config.dateOverrides?.[dateStr] || currentTime + duration <= endTime)) {
      const timeString = this.formatTime(currentTime, this.config.settings.timeFormat);
      slots.push(timeString);
      currentTime += duration;
    }

    return slots;
  }

  // Parse time string (HH:MM) to minutes since midnight
  parseTime(timeStr) {
    const [hours, minutes] = timeStr.split(':').map(Number);
    return hours * 60 + minutes;
  }

  // Format minutes since midnight to time string
  formatTime(minutes, format = '12hour') {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    
    if (format === '24hour') {
      return `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}`;
    } else {
      // 12-hour format
      const period = hours >= 12 ? 'PM' : 'AM';
      const displayHours = hours === 0 ? 12 : hours > 12 ? hours - 12 : hours;
      const displayMins = mins.toString().padStart(2, '0');
      return `${displayHours.toString().padStart(2, '0')}:${displayMins} ${period}`;
    }
  }

  // Get enabled days
  getEnabledDays() {
    if (!this.config) return [];
    
    return Object.keys(this.config.businessHours)
      .filter(day => this.config.businessHours[day].enabled);
  }

  // Get display text for schedule
  getScheduleDisplayText() {
    if (!this.config || !this.config.displayText) {
      return "Times available: Check calendar for availability";
    }

    const enabledDays = this.getEnabledDays();
    const scheduleLines = enabledDays.map(day => 
      this.config.displayText.scheduleText[day] || `${day}: Check calendar`
    );

    // Normalise any legacy "$20" description stored in Firestore to the current pricing text.
    const rawDesc = this.config.displayText.availabilityDescription || '';
    const description = rawDesc.replace(/Each cut is \$20\.?/, 'Fade or Trim: $20 · Both: $25.');
    return `${description}<br>${scheduleLines.join('<br>')}`;
  }

  // Check if a specific date is blocked
  isDateBlocked(dateStr) {
    if (!this.config || !this.config.blockedDates) {
      return false;
    }
    return !!this.config.blockedDates[dateStr]; // Convert to boolean
  }

  // Get all blocked dates
  getBlockedDates() {
    if (!this.config || !this.config.blockedDates) {
      return [];
    }
    return Object.keys(this.config.blockedDates);
  }

  // Check if a date should be available for booking
  isDateAvailable(dateStr) {
    // Check if date is blocked
    if (this.isDateBlocked(dateStr)) {
      return false;
    }

    // Check if the day of week is enabled
    const date = new Date(dateStr);
    const dayName = date.toLocaleString('en-US', { weekday: 'long' });
    const dayConfig = dateStr ? this.getHoursForDate(dateStr) : this.config.businessHours[dayName];

    return dayConfig && dayConfig.enabled;
  }

  // Get blocked time windows for a specific date (array of {startTime, endTime, reason})
  getBlockedTimesForDate(dateStr) {
    if (!this.config || !this.config.blockedTimes) return [];
    const list = this.config.blockedTimes[dateStr];
    return Array.isArray(list) ? list : [];
  }

  // Get one-off blocked windows plus the weekly lunch break for this date.
  getUnavailableWindowsForDate(dateStr) {
    const windows = [...this.getBlockedTimesForDate(dateStr)];
    const lunchBreak = this.config && this.config.lunchBreak;
    if (lunchBreak && lunchBreak.enabled && lunchBreak.startTime && lunchBreak.endTime) {
      windows.push({
        startTime: lunchBreak.startTime,
        endTime: lunchBreak.endTime,
        reason: 'Lunch break'
      });
    }
    return windows;
  }

  // Parse a slot label like "09:00 AM", "1:30 PM", or "13:00" to minutes since midnight
  parseDisplayTime(slotTime) {
    if (!slotTime || typeof slotTime !== 'string') return null;
    const trimmed = slotTime.trim().toUpperCase();
    const match = trimmed.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/);
    if (!match) return null;
    let hours = parseInt(match[1], 10);
    const minutes = parseInt(match[2], 10);
    const period = match[3];
    if (period === 'AM') {
      if (hours === 12) hours = 0;
    } else if (period === 'PM') {
      if (hours !== 12) hours += 12;
    }
    return hours * 60 + minutes;
  }

  // Check whether a specific slot time on a given date falls inside a blocked window
  isSlotBlocked(dateStr, slotTime) {
    const windows = this.getUnavailableWindowsForDate(dateStr);
    if (windows.length === 0) return false;
    const slotMin = this.parseDisplayTime(slotTime);
    if (slotMin == null) return false;
    const date = new Date(`${dateStr}T12:00:00`);
    const dayName = date.toLocaleString('en-US', { weekday: 'long' });
    const dayConfig = this.getHoursForDate(dateStr);
    const slotEnd = slotMin + (Number(dayConfig && dayConfig.slotDuration) || 30);
    return windows.some(w => {
      const start = this.parseTime(w.startTime || '00:00');
      let end = this.parseTime(w.endTime || '00:00');
      if (end === 0 && w.endTime === '00:00') end = 1440;
      return slotMin < end && slotEnd > start;
    });
  }
}

// Export for use in other files
if (typeof window !== 'undefined') {
  window.AvailabilityManager = AvailabilityManager;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = AvailabilityManager;
}
