// Leaderboard System for Mexi Cuts
// Shows most frequent customers based on average weeks between haircuts
// Uses pre-calculated frequency stats from user profiles (tracked from Feb 14, 2026)

console.log('🏆 Leaderboard.js loaded');

// Calculate leaderboard data using public-safe leaderboard collection
async function calculateLeaderboard() {
  try {
    console.log('📊 Loading leaderboard from public leaderboard collection...');
    
    // Get precomputed leaderboard entries (top 100, ordered by position)
    const snapshot = await db.collection('leaderboardPublic')
      .orderBy('position')
      .limit(100)
      .get();
    
    if (snapshot.empty) {
      console.log('No leaderboard data found');
      return [];
    }

    const leaderboardData = [];

    // Convert docs into the shape used by the UI
    for (const doc of snapshot.docs) {
      const data = doc.data();
      const lastVisitTimestamp = data.lastVisit;
      leaderboardData.push({
        userId: doc.id,
        position: data.position || leaderboardData.length + 1,
        name: data.displayName || 'Customer',
        totalVisits: data.totalVisits || 0,
        averageWeeks: data.averageWeeks || 0,
        lastVisit: lastVisitTimestamp && lastVisitTimestamp.toDate ? lastVisitTimestamp.toDate() : new Date(),
        // firstVisit not currently used in UI; keep for future if needed
        firstVisit: null
      });
    }

    console.log(`✅ Leaderboard loaded: ${leaderboardData.length} customers ranked`);
    return leaderboardData;

  } catch (error) {
    console.error('Error loading leaderboard:', error);
    return [];
  }
}

// Parse booking timeSlot to Date object
function parseBookingDate(timeSlot) {
  try {
    // Format: "2025-08-23 05:30 PM"
    const [datePart, timePart, ampm] = timeSlot.split(' ');
    const [year, month, day] = datePart.split('-');
    const [hour, minute] = timePart.split(':');
    
    let hour24 = parseInt(hour);
    if (ampm === 'PM' && hour24 !== 12) {
      hour24 += 12;
    } else if (ampm === 'AM' && hour24 === 12) {
      hour24 = 0;
    }
    
    return new Date(year, month - 1, day, hour24, parseInt(minute));
  } catch (error) {
    console.error('Error parsing booking date:', timeSlot, error);
    return new Date(0);
  }
}

// Format weeks to readable string — always in weeks for consistency
function formatWeeks(weeks) {
  if (weeks < 1) {
    const days = Math.round(weeks * 7);
    return `${days} day${days !== 1 ? 's' : ''}`;
  }
  return `${weeks.toFixed(1)} week${weeks.toFixed(1) !== '1.0' ? 's' : ''}`;
}

// Display skeleton/placeholder leaderboard
function displaySkeletonLeaderboard(container) {
  let html = `
    <div style="max-width: 800px; margin: 0 auto; padding: 0 10px;">
      <h2 style="color: #CE1126; text-align: center; margin-bottom: 8px; font-size: clamp(1rem, 4vw, 1.8rem); line-height: 1.4;">🏆 Most Loyal Customers</h2>
      <p style="text-align: center; color: #ccc; margin-bottom: 8px; font-size: clamp(0.7rem, 2.5vw, 0.9rem); font-family: 'VT323', monospace; line-height: 1.5;">
        Ranked by how frequently they come in for haircuts
      </p>
      <p style="text-align: center; color: #999; margin-bottom: 20px; font-size: clamp(0.6rem, 2vw, 0.75rem); font-family: 'VT323', monospace; font-style: italic;">
        📅 Tracking started Feb 14, 2026
      </p>

      <div style="display: flex; flex-direction: column; gap: 12px;">
  `;

  // Create 10 placeholder entries
  const placeholders = [
    { rank: 1, medal: '🥇', borderColor: '#FFD700', bgColor: 'rgba(255, 215, 0, 0.1)' },
    { rank: 2, medal: '🥈', borderColor: '#C0C0C0', bgColor: 'rgba(192, 192, 192, 0.1)' },
    { rank: 3, medal: '🥉', borderColor: '#CD7F32', bgColor: 'rgba(205, 127, 50, 0.1)' },
    { rank: 4, medal: '#4', borderColor: '#555', bgColor: '#1a1a1a' },
    { rank: 5, medal: '#5', borderColor: '#555', bgColor: '#1a1a1a' },
    { rank: 6, medal: '#6', borderColor: '#555', bgColor: '#1a1a1a' },
    { rank: 7, medal: '#7', borderColor: '#555', bgColor: '#1a1a1a' },
    { rank: 8, medal: '#8', borderColor: '#555', bgColor: '#1a1a1a' },
    { rank: 9, medal: '#9', borderColor: '#555', bgColor: '#1a1a1a' },
    { rank: 10, medal: '#10', borderColor: '#555', bgColor: '#1a1a1a' }
  ];

  placeholders.forEach(({ rank, medal, borderColor, bgColor }) => {
    html += `
      <div style="
        background: ${bgColor};
        border: 2px solid ${borderColor};
        border-radius: 10px;
        padding: 15px;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 12px;
        opacity: 0.5;
      ">
        
        <!-- Rank Badge -->
        <div style="
          font-size: clamp(1.3rem, 5vw, 2rem);
          font-weight: bold;
          min-width: 45px;
          text-align: center;
          color: ${rank <= 3 ? borderColor : '#CE1126'};
        ">
          ${medal}
        </div>

        <!-- Placeholder Info -->
        <div style="flex: 1; min-width: 120px;">
          <div style="font-size: clamp(0.8rem, 3vw, 1rem); font-weight: bold; color: #666; margin-bottom: 4px;">
            ${rank === 1 ? 'Be the first!' : 'Available spot'}
          </div>
          <div style="font-size: clamp(0.6rem, 2.5vw, 0.75rem); color: #555; font-family: 'VT323', monospace;">
            ${rank === 1 ? 'Come in regularly to claim the top spot!' : 'Keep coming back to earn this position'}
          </div>
        </div>

        <!-- Frequency Placeholder -->
        <div style="
          text-align: center;
          padding: 10px 12px;
          background: rgba(0, 104, 71, 0.1);
          border: 2px solid #444;
          border-radius: 8px;
          min-width: 80px;
          flex-shrink: 0;
        ">
          <div style="font-size: clamp(1rem, 4vw, 1.3rem); font-weight: bold; color: #666; font-family: 'VT323', monospace;">
            ---
          </div>
          <div style="font-size: clamp(0.55rem, 2vw, 0.7rem); color: #555; margin-top: 3px; font-family: 'VT323', monospace;">
            avg frequency
          </div>
        </div>

      </div>
    `;
  });

  html += `
      </div>

      <!-- Explanation -->
      <div style="
        margin-top: 20px;
        padding: 15px;
        background: #2a2a2a;
        border: 1px solid #555;
        border-radius: 8px;
        text-align: center;
      ">
        <p style="color: #ccc; font-size: clamp(0.65rem, 2.5vw, 0.8rem); line-height: 1.5; font-family: 'VT323', monospace; margin: 0 0 10px 0;">
          💡 <strong>How it works:</strong> Customers are ranked by how frequently they come in for haircuts.
          Only one visit per customer per Brisbane day counts. The lower the average time between visits, the higher they rank!
        </p>
        <div style="padding: 12px; background: rgba(206, 17, 38, 0.1); border: 1px solid #CE1126; border-radius: 6px; margin-bottom: 10px;">
          <p style="color: #CE1126; font-size: clamp(0.6rem, 2.5vw, 0.8rem); margin: 0; font-family: 'VT323', monospace;">
            🎯 <strong>Requirements:</strong> You need completed haircuts on at least 2 different days since Feb 14, 2026 to appear on the leaderboard
          </p>
        </div>
        <p style="color: #999; font-size: clamp(0.6rem, 2vw, 0.75rem); line-height: 1.4; font-family: 'VT323', monospace; margin: 0;">
          📊 Stats are calculated daily and updated automatically
        </p>
      </div>
    </div>
  `;

  container.innerHTML = html;
}

// Display leaderboard on page
async function displayLeaderboard() {
  const leaderboardContainer = document.getElementById('leaderboard');
  
  if (!leaderboardContainer) {
    console.log('Leaderboard container not found');
    return;
  }

  // Check if mobile
  const isMobile = window.innerWidth <= 600;

  // Show loading state
  leaderboardContainer.innerHTML = `
    <div style="text-align: center; padding: 40px; color: #ccc;">
      <p style="font-size: 16px; font-family: 'VT323', monospace;">🏆 Loading leaderboard...</p>
    </div>
  `;

  const firebaseUser = firebase.auth().currentUser;

  // Load the signed-in customer's private progress as well as the public ranks.
  // Customers do not get a public leaderboard document until they qualify.
  const [leaderboardData, currentUserProfile] = await Promise.all([
    calculateLeaderboard(),
    firebaseUser
      ? db.collection('users').doc(firebaseUser.uid).get()
          .then(doc => doc.exists ? doc.data() : null)
          .catch(error => {
            console.error('Error loading leaderboard progress:', error);
            return null;
          })
      : Promise.resolve(null)
  ]);

  // If no data, show skeleton/placeholder
  if (leaderboardData.length === 0) {
    displaySkeletonLeaderboard(leaderboardContainer);
    return;
  }

  // Show the public podium, plus the signed-in customer's position below it.
  const topThree = leaderboardData.slice(0, 3);
  const currentUserEntry = firebaseUser
    ? leaderboardData.find(customer => customer.userId === firebaseUser.uid)
    : null;

  // Build HTML with mobile-responsive styles
  let html = `
    <div style="max-width: 800px; margin: 0 auto; padding: 0 10px;">
      <h2 style="color: #CE1126; text-align: center; margin-bottom: 8px; font-size: clamp(1rem, 4vw, 1.8rem); line-height: 1.4;">🏆 Most Loyal Customers</h2>
      <p style="text-align: center; color: #ccc; margin-bottom: 20px; font-size: clamp(0.7rem, 2.5vw, 0.9rem); font-family: 'VT323', monospace; line-height: 1.5;">
        Ranked by how frequently they come in for haircuts
      </p>

      <div style="display: flex; flex-direction: column; gap: 12px;">
  `;

  topThree.forEach((customer, index) => {
    const rank = customer.position || index + 1;
    const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `#${rank}`;
    const borderColor = rank === 1 ? '#FFD700' : rank === 2 ? '#C0C0C0' : rank === 3 ? '#CD7F32' : '#555';
    const bgColor = rank === 1 ? 'rgba(255, 215, 0, 0.1)' : rank === 2 ? 'rgba(192, 192, 192, 0.1)' : rank === 3 ? 'rgba(205, 127, 50, 0.1)' : '#1a1a1a';

    // Calculate days since last visit
    const daysSinceLastVisit = Math.floor((new Date() - customer.lastVisit) / (1000 * 60 * 60 * 24));
    const lastVisitText = daysSinceLastVisit === 0 ? 'Today' : 
                          daysSinceLastVisit === 1 ? 'Yesterday' : 
                          `${daysSinceLastVisit} days ago`;

    html += `
      <div style="
        background: ${bgColor};
        border: 2px solid ${borderColor};
        border-radius: 10px;
        padding: 15px;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 12px;
      ">
        
        <!-- Rank Badge -->
        <div style="
          font-size: clamp(1.3rem, 5vw, 2rem);
          font-weight: bold;
          min-width: 45px;
          text-align: center;
          color: ${rank <= 3 ? borderColor : '#CE1126'};
        ">
          ${medal}
        </div>

        <!-- Customer Info -->
        <div style="flex: 1; min-width: 120px;">
          <div style="font-size: clamp(0.85rem, 3.5vw, 1.1rem); font-weight: bold; color: white; margin-bottom: 4px; word-break: break-word;">
            ${customer.name}
          </div>
          <div style="font-size: clamp(0.65rem, 2.5vw, 0.8rem); color: #999; display: flex; flex-wrap: wrap; gap: 8px; font-family: 'VT323', monospace;">
            <span>📊 ${customer.totalVisits} visit${customer.totalVisits !== 1 ? 's' : ''}</span>
            <span>📅 ${lastVisitText}</span>
          </div>
        </div>

        <!-- Frequency Score -->
        <div style="
          text-align: center;
          padding: 10px 12px;
          background: rgba(0, 104, 71, 0.2);
          border: 2px solid #006847;
          border-radius: 8px;
          min-width: 80px;
          flex-shrink: 0;
        ">
          <div style="font-size: clamp(1rem, 4vw, 1.3rem); font-weight: bold; color: #4CAF50; font-family: 'VT323', monospace;">
            ${formatWeeks(customer.averageWeeks)}
          </div>
          <div style="font-size: clamp(0.55rem, 2vw, 0.7rem); color: #999; margin-top: 3px; font-family: 'VT323', monospace;">
            avg frequency
          </div>
        </div>

      </div>
    `;
  });

  // If the signed-in customer is outside the podium, keep their rank visible.
  if (currentUserEntry && currentUserEntry.position > 3) {
    const daysSinceLastVisit = Math.floor((new Date() - currentUserEntry.lastVisit) / (1000 * 60 * 60 * 24));
    const lastVisitText = daysSinceLastVisit === 0 ? 'Today' :
                          daysSinceLastVisit === 1 ? 'Yesterday' :
                          `${daysSinceLastVisit} days ago`;

    html += `
      <div style="display: flex; align-items: center; gap: 10px; margin: 5px 0; color: #777; font-family: 'VT323', monospace;">
        <span style="height: 1px; flex: 1; background: #444;"></span>
        <span>Your position</span>
        <span style="height: 1px; flex: 1; background: #444;"></span>
      </div>

      <div style="
        background: rgba(206, 17, 38, 0.12);
        border: 2px solid #CE1126;
        border-radius: 10px;
        padding: 15px;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 12px;
      ">
        <div style="font-size: clamp(1.3rem, 5vw, 2rem); font-weight: bold; min-width: 45px; text-align: center; color: #CE1126;">
          #${currentUserEntry.position}
        </div>

        <div style="flex: 1; min-width: 120px;">
          <div style="font-size: clamp(0.85rem, 3.5vw, 1.1rem); font-weight: bold; color: white; margin-bottom: 4px; word-break: break-word;">
            ${currentUserEntry.name} <span style="color: #CE1126; font-family: 'VT323', monospace;">(You)</span>
          </div>
          <div style="font-size: clamp(0.65rem, 2.5vw, 0.8rem); color: #999; display: flex; flex-wrap: wrap; gap: 8px; font-family: 'VT323', monospace;">
            <span>📊 ${currentUserEntry.totalVisits} visit${currentUserEntry.totalVisits !== 1 ? 's' : ''}</span>
            <span>📅 ${lastVisitText}</span>
          </div>
        </div>

        <div style="text-align: center; padding: 10px 12px; background: rgba(0, 104, 71, 0.2); border: 2px solid #006847; border-radius: 8px; min-width: 80px; flex-shrink: 0;">
          <div style="font-size: clamp(1rem, 4vw, 1.3rem); font-weight: bold; color: #4CAF50; font-family: 'VT323', monospace;">
            ${formatWeeks(currentUserEntry.averageWeeks)}
          </div>
          <div style="font-size: clamp(0.55rem, 2vw, 0.7rem); color: #999; margin-top: 3px; font-family: 'VT323', monospace;">
            avg frequency
          </div>
        </div>
      </div>
    `;
  }

  // A customer needs two completed haircuts before an average frequency and
  // leaderboard position can be calculated. Show their progress until then.
  if (firebaseUser && !currentUserEntry) {
    const completedHaircuts = Math.max(
      0,
      Number(currentUserProfile?.frequencyStats?.completedBookingsSinceFeb14) || 0
    );
    const haircutsNeeded = Math.max(0, 2 - completedHaircuts);
    const progressPercent = Math.min(100, (completedHaircuts / 2) * 100);

    html += `
      <div style="display: flex; align-items: center; gap: 10px; margin: 5px 0; color: #777; font-family: 'VT323', monospace;">
        <span style="height: 1px; flex: 1; background: #444;"></span>
        <span>Your progress</span>
        <span style="height: 1px; flex: 1; background: #444;"></span>
      </div>

      <div style="background: rgba(206, 17, 38, 0.12); border: 2px solid #CE1126; border-radius: 10px; padding: 18px;">
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap;">
          <div>
            <div style="font-size: clamp(0.9rem, 3.5vw, 1.15rem); font-weight: bold; color: white; margin-bottom: 6px;">
              Not ranked yet
            </div>
            <div style="font-size: clamp(0.7rem, 2.5vw, 0.9rem); color: #ccc; font-family: 'VT323', monospace; line-height: 1.5;">
              ${haircutsNeeded} more visit${haircutsNeeded !== 1 ? 's' : ''} on separate days needed to unlock your ranking.
            </div>
          </div>
          <div style="color: #4CAF50; font-size: clamp(0.8rem, 3vw, 1rem); font-family: 'VT323', monospace; white-space: nowrap;">
            ${Math.min(completedHaircuts, 2)} / 2 completed
          </div>
        </div>

        <div role="progressbar" aria-label="Leaderboard qualification progress" aria-valuemin="0" aria-valuemax="2" aria-valuenow="${Math.min(completedHaircuts, 2)}" style="height: 8px; margin-top: 14px; overflow: hidden; background: #333; border-radius: 999px;">
          <div style="height: 100%; width: ${progressPercent}%; background: #006847; border-radius: inherit;"></div>
        </div>
      </div>
    `;
  }

  html += `
      </div>

      <!-- Explanation -->
      <div style="
        margin-top: 20px;
        padding: 15px;
        background: #2a2a2a;
        border: 1px solid #555;
        border-radius: 8px;
        text-align: center;
      ">
        <p style="color: #ccc; font-size: clamp(0.65rem, 2.5vw, 0.8rem); line-height: 1.5; font-family: 'VT323', monospace; margin: 0 0 10px 0;">
          💡 <strong>How it works:</strong> Customers are ranked by how frequently they come in for haircuts.
          Only one visit per customer per Brisbane day counts. The lower the average time between visits, the higher they rank!
        </p>
        <p style="color: #999; font-size: clamp(0.6rem, 2vw, 0.75rem); line-height: 1.4; font-family: 'VT323', monospace; margin: 0;">
          📊 Stats are calculated daily from bookings since February 14, 2026
        </p>
      </div>
    </div>
  `;

  leaderboardContainer.innerHTML = html;
}

// Initialize leaderboard when page loads
document.addEventListener('DOMContentLoaded', () => {
  let authListenerAttached = false;

  // Wait for Firebase to initialize
  const checkDatabase = () => {
    if (window.db) {
      if (!authListenerAttached) {
        authListenerAttached = true;
        console.log('✅ Database ready, watching authentication for leaderboard...');

        // Waiting for this callback ensures persisted login state has been restored
        // before deciding whether to show the customer's personal rank.
        firebase.auth().onAuthStateChanged(() => displayLeaderboard());
      }
    } else {
      setTimeout(checkDatabase, 500);
    }
  };
  
  setTimeout(checkDatabase, 500);
});

// Export function for manual refresh
window.refreshLeaderboard = displayLeaderboard;
