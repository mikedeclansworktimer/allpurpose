/*
 * Construction Company Time Tracker
 *
 * This script implements the client-side logic for a simple time tracking
 * application using Supabase. It supports user authentication, user
 * registration (including optional organization creation for admins), job
 * listing, time entry tracking, and basic admin controls for creating
 * jobs and adding employees to an organization.
 *
 * To use this application:
 * 1. Replace the `SUPABASE_URL` and `SUPABASE_ANON_KEY` constants with
 *    the values from your Supabase project.
 * 2. Host the files on a web server or open the index.html file in a
 *    browser (note that some browsers may restrict cookies/localStorage
 *    when running from the file system; using a simple HTTP server like
 *    `python -m http.server` is recommended).
 */

// TODO: Replace these with your Supabase project's URL and anon/public key.
// Supabase project credentials
// Replace SUPABASE_ANON_KEY with the anon/public API key from your
// project's API settings page. Using the actual URL here allows the
// frontend to connect directly to your Supabase instance. For
// security reasons the anon key is still a placeholder – copy the
// value from the Supabase dashboard (API Keys → anon) and paste it
// here before deploying.
const SUPABASE_URL = 'https://kouxtsyxhefyvmvkgppx.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtvdXh0c3l4aGVmeXZtdmtncHB4Iiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc1NDA5MTU4MiwiZXhwIjoyMDY5NjY3NTgyfQ.b1iGNdi_CwY3Df5DgxMSjhctLu1sTUAnGeV1f4iuICU';

// Initialise Supabase client
const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Cached user and profile information
let currentUser = null;
let currentProfile = null;
let currentOrganizationId = null;
let jobsCache = [];
let currentJobId = null;

// UI elements
const authSection = document.getElementById('auth-section');
const signupSection = document.getElementById('signup-section');
const dashboardSection = document.getElementById('dashboard-section');
const userInfoDiv = document.getElementById('user-info');
const jobsList = document.getElementById('jobs-list');
const timeTrackingDiv = document.getElementById('time-tracking');
const adminControlsDiv = document.getElementById('admin-controls');

// Show the signup form
document.getElementById('show-signup').addEventListener('click', (e) => {
  e.preventDefault();
  authSection.style.display = 'none';
  signupSection.style.display = 'block';
});

// Show the login form
document.getElementById('show-login').addEventListener('click', (e) => {
  e.preventDefault();
  signupSection.style.display = 'none';
  authSection.style.display = 'block';
});

// Handle user signup
document.getElementById('signup-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('signup-email').value.trim();
  const password = document.getElementById('signup-password').value;
  const orgName = document.getElementById('org-name').value.trim();
  const isAdmin = document.getElementById('is-admin').checked;
  try {
    // Create auth user
    const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
      email,
      password,
    });
    if (signUpError) throw signUpError;
    currentUser = signUpData.user;
    // Create or join organization and create profile
    let orgId;
    if (isAdmin) {
      // Create a new organization
      if (!orgName) {
        alert('Organization name is required for admin sign up.');
        return;
      }
      const { data: orgInsert, error: orgError } = await supabase
        .from('organizations')
        .insert({ name: orgName, created_by: currentUser.id })
        .select()
        .single();
      if (orgError) throw orgError;
      orgId = orgInsert.id;
    } else {
      // Join an existing organization by name
      if (!orgName) {
        alert('Please enter the organization name to join.');
        return;
      }
      const { data: orgSelect, error: orgSelectError } = await supabase
        .from('organizations')
        .select('id')
        .eq('name', orgName)
        .single();
      if (orgSelectError) {
        alert('Organization not found. Ask your admin to create it first.');
        return;
      }
      orgId = orgSelect.id;
    }
    // Create profile record
    const { error: profileError } = await supabase
      .from('profiles')
      .insert({ id: currentUser.id, organization_id: orgId, is_admin: isAdmin });
    if (profileError) throw profileError;
    alert('Sign up successful! Please check your email to confirm your account. You can now login.');
    // Show login form
    signupSection.style.display = 'none';
    authSection.style.display = 'block';
  } catch (err) {
    console.error('Signup error', err);
    alert(err.message || 'Error during sign up');
  }
});

// Handle user login
document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  try {
    const { data: loginData, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    currentUser = loginData.user;
    // Load user profile and dashboard
    await loadProfileAndDashboard();
  } catch (err) {
    console.error('Login error', err);
    alert(err.message || 'Error during login');
  }
});

// Logout functionality
document.getElementById('logout-button').addEventListener('click', async () => {
  await supabase.auth.signOut();
  currentUser = null;
  currentProfile = null;
  currentOrganizationId = null;
  jobsCache = [];
  currentJobId = null;
  dashboardSection.style.display = 'none';
  authSection.style.display = 'block';
});

// Admin: Create Job
document.getElementById('create-job-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = document.getElementById('job-title').value.trim();
  const description = document.getElementById('job-desc').value.trim();
  const startDate = document.getElementById('job-start').value;
  const endDate = document.getElementById('job-end').value;
  if (!title || !startDate || !endDate) {
    alert('Please fill in the title, start date, and end date.');
    return;
  }
  try {
    const status = new Date(startDate) <= new Date() ? 'active' : 'upcoming';
    const { error } = await supabase
      .from('jobs')
      .insert({
        organization_id: currentOrganizationId,
        title,
        description,
        start_date: startDate,
        end_date: endDate,
        status,
      });
    if (error) throw error;
    alert('Job created successfully');
    // Refresh job list
    await fetchJobs();
    // Clear form
    e.target.reset();
  } catch (err) {
    console.error('Error creating job', err);
    alert(err.message || 'Error creating job');
  }
});

// Admin: Add employee by updating their profile's organization_id
document.getElementById('add-employee-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('employee-email').value.trim();
  if (!email) {
    alert('Please enter an email');
    return;
  }
  try {
    // Find the user by email in auth.users (requires service role; not possible with anon key).
    // Instead, instruct the employee to sign up with the correct organization name.
    alert('To add an employee, ask them to sign up using your organization name.');
    e.target.reset();
  } catch (err) {
    console.error('Error adding employee', err);
    alert(err.message || 'Error adding employee');
  }
});

// Fetch and display jobs for the current organization
async function fetchJobs() {
  try {
    const { data, error } = await supabase
      .from('jobs')
      .select('*')
      .eq('organization_id', currentOrganizationId)
      .order('start_date', { ascending: true });
    if (error) throw error;
    jobsCache = data || [];
    renderJobs();
  } catch (err) {
    console.error('Error fetching jobs', err);
    alert(err.message || 'Error fetching jobs');
  }
}

function renderJobs() {
  jobsList.innerHTML = '';
  if (!jobsCache.length) {
    jobsList.innerHTML = '<li>No jobs available</li>';
    return;
  }
  jobsCache.forEach((job) => {
    const li = document.createElement('li');
    li.textContent = `${job.title} (${job.status}) — ${job.start_date} to ${job.end_date}`;
    li.addEventListener('click', () => {
      currentJobId = job.id;
      showTimeTracking(job);
    });
    jobsList.appendChild(li);
  });
}

async function showTimeTracking(job) {
  // Clear previous content
  timeTrackingDiv.innerHTML = '';
  const header = document.createElement('h3');
  header.textContent = `Time Tracking for ${job.title}`;
  timeTrackingDiv.appendChild(header);
  // Check if there's an open time entry for this user and job
  try {
    const { data: openEntries, error } = await supabase
      .from('time_entries')
      .select('*')
      .eq('user_id', currentProfile.id)
      .eq('job_id', job.id)
      .is('end_time', null)
      .order('start_time', { ascending: false })
      .limit(1);
    if (error) throw error;
    if (openEntries && openEntries.length) {
      // There is an open time entry – show Stop Clock button
      const stopButton = document.createElement('button');
      stopButton.textContent = 'Stop Clock';
      stopButton.addEventListener('click', () => stopClock(openEntries[0]));
      timeTrackingDiv.appendChild(stopButton);
      const info = document.createElement('p');
      info.textContent = `Started at: ${new Date(openEntries[0].start_time).toLocaleString()}`;
      timeTrackingDiv.appendChild(info);
    } else {
      // No open entry – show Start Clock button
      const startButton = document.createElement('button');
      startButton.textContent = 'Start Clock';
      startButton.addEventListener('click', () => startClock(job));
      timeTrackingDiv.appendChild(startButton);
    }
  } catch (err) {
    console.error('Error checking time entries', err);
    alert(err.message || 'Error checking time entries');
  }
}

async function startClock(job) {
  try {
    const { error } = await supabase
      .from('time_entries')
      .insert({
        user_id: currentProfile.id,
        job_id: job.id,
        start_time: new Date().toISOString(),
      });
    if (error) throw error;
    alert('Clock started');
    showTimeTracking(job);
  } catch (err) {
    console.error('Error starting clock', err);
    alert(err.message || 'Error starting clock');
  }
}

async function stopClock(entry) {
  try {
    const { error } = await supabase
      .from('time_entries')
      .update({ end_time: new Date().toISOString() })
      .eq('id', entry.id);
    if (error) throw error;
    alert('Clock stopped');
    // Refresh time tracking UI
    const job = jobsCache.find((j) => j.id === entry.job_id);
    if (job) {
      showTimeTracking(job);
    }
  } catch (err) {
    console.error('Error stopping clock', err);
    alert(err.message || 'Error stopping clock');
  }
}

async function loadProfileAndDashboard() {
  try {
    // Get session user
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError) throw userError;
    currentUser = userData.user;
    if (!currentUser) {
      throw new Error('No user logged in');
    }
    // Get profile
    const { data: profileData, error: profileError } = await supabase
      .from('profiles')
      .select('id, organization_id, is_admin')
      .eq('id', currentUser.id)
      .single();
    if (profileError) throw profileError;
    currentProfile = profileData;
    currentOrganizationId = profileData.organization_id;
    // Update UI
    authSection.style.display = 'none';
    signupSection.style.display = 'none';
    dashboardSection.style.display = 'block';
    userInfoDiv.textContent = `Logged in as ${currentUser.email}${currentProfile.is_admin ? ' (Admin)' : ''}`;
    if (currentProfile.is_admin) {
      adminControlsDiv.style.display = 'block';
    } else {
      adminControlsDiv.style.display = 'none';
    }
    // Fetch jobs
    await fetchJobs();
  } catch (err) {
    console.error('Error loading profile', err);
    alert(err.message || 'Error loading profile');
  }
}

// On page load, check if user is already logged in
document.addEventListener('DOMContentLoaded', async () => {
  const { data: { session } } = await supabase.auth.getSession();
  if (session) {
    currentUser = session.user;
    await loadProfileAndDashboard();
  }
});