const registerServiceWorker = async () => {
	if ("serviceWorker" in navigator) {
		try {
			const registration = await navigator.serviceWorker.register("/sw.js", {
				scope: "./",
			});
			if (registration.installing) {
				console.log("Service worker installing");
			} else if (registration.waiting) {
				console.log("Service worker installed");
			} else if (registration.active) {
				console.log("Service worker active");
			}
		} catch (error) {
			console.error(`Registration failed with ${error}`);
		}
	}
};
// registerServiceWorker();
// Get references to the new HTML structure
const staticFallbackMessage = document.getElementById(
	"static-fallback-message",
);
const appContent = document.getElementById("app-content");

// References to elements within app-content
const beerLiquid = document.getElementById("beer-liquid");
const infoDisplay = document.getElementById("info-display"); // Still useful for live data
const glassContainer = document.getElementById("glass-container");

// Configuration (remains the same)
const SENSOR_FREQUENCY = 60; // Hz for Generic Sensor API

let acl = null;
let hasReceivedMotionData = false;
let activeSensorType = null;
let fluidWorker = null;
let workerReady = false;
let wakeLock = null;

// For minimal dynamic info once app is running (optional)
let latestSensorData = null;
let latestFluidState = null;

// Simplified display function for internal app use (e.g., showing live tilt values)
// This will only be visible if the app successfully starts.
function updateDynamicInfoDisplay() {
	if (!infoDisplay || !hasReceivedMotionData) return; // Only update if app is active

	let message = "";
	if (latestSensorData) {
		message += `Sensor: ${latestSensorData.source} | X: ${latestSensorData.x.toFixed(1)}, Y: ${latestSensorData.y.toFixed(1)}, Z: ${latestSensorData.z.toFixed(1)}`;
	}
	if (workerReady && latestFluidState) {
		if (message) message += "<br>";
		message += `WASM Tilt: X=${latestFluidState.tilt_x_deg.toFixed(1)}°, Z=${latestFluidState.tilt_z_deg.toFixed(1)}°`;
	} else if (latestSensorData && window.Worker && !workerReady) {
		if (message) message += " (WASM loading...)";
	}

	infoDisplay.innerHTML = message;
	infoDisplay.style.display = message ? "block" : "none"; // Show if there's content
	infoDisplay.style.color = "white"; // Default color for info
}

// Handler for Generic Sensor API's 'reading' event
function handleGenericSensorReading() {
	if (!acl || acl.x === null || acl.y === null || acl.z === null) {
		// No error display here, static message remains if this is the only sensor type
		// and it fails to provide data.
		console.warn("Generic sensor data is null.");
		return;
	}
	processMotionData(acl.x, acl.y, acl.z, "GenericSensor");
}

// Handler for DeviceMotionEvent
function handleDeviceMotionEvent(event) {
	if (
		!event.accelerationIncludingGravity ||
		(event.accelerationIncludingGravity.x === null &&
			event.accelerationIncludingGravity.y === null &&
			event.accelerationIncludingGravity.z === null)
	) {
		console.warn("DeviceMotionEvent data is null.");
		return;
	}
	const acc = event.accelerationIncludingGravity;
	processMotionData(acc.x, acc.y, acc.z, "DeviceMotionEvent");
}

async function tryGenericSensorAPI() {
	if (!("Accelerometer" in window)) {
		console.log("Generic Accelerometer API not supported.");
		return false;
	}
	try {
		const permissionStatus = await navigator.permissions.query({
			name: "accelerometer",
		});
		if (permissionStatus.state === "denied") {
			console.warn("Accelerometer access denied (Generic Sensor).");
			return false;
		}
		acl = new Accelerometer({ frequency: SENSOR_FREQUENCY });
		acl.addEventListener("activate", () =>
			console.log("Generic Accelerometer activated."),
		);
		acl.addEventListener("error", (event) => {
			console.error(
				`Generic Accelerometer error: ${event.error.name}`,
				event.error,
			);
			acl = null; // Clear faulty sensor
			if (activeSensorType !== "DeviceMotionEvent") {
				// Prevent loop if fallback already tried
				tryDeviceMotionEvent(); // Attempt fallback
			}
		});
		acl.addEventListener("reading", handleGenericSensorReading);
		await acl.start();
		activeSensorType = "GenericSensorAPI";
		console.log("Generic Accelerometer started.");
		return true;
	} catch (error) {
		console.error("Error initializing Generic Accelerometer:", error);
		acl = null;
		return false;
	}
}

async function tryDeviceMotionEvent() {
	console.log("Attempting to use DeviceMotionEvent.");
	activeSensorType = "DeviceMotionEvent"; // Tentatively set
	if (
		typeof DeviceMotionEvent !== "undefined" &&
		typeof DeviceMotionEvent.requestPermission === "function"
	) {
		try {
			const permissionState = await DeviceMotionEvent.requestPermission();
			if (permissionState === "granted") {
				window.addEventListener("devicemotion", handleDeviceMotionEvent, {
					passive: true,
				});
				console.log(
					"DeviceMotionEvent (iOS) permission granted and listener added.",
				);
			} else {
				console.warn("Permission for DeviceMotionEvent denied (iOS).");
				activeSensorType = null;
			}
		} catch (error) {
			console.error(
				`DeviceMotionEvent permission error (iOS): ${error.message}.`,
			);
			activeSensorType = null;
		}
	} else if ("DeviceMotionEvent" in window) {
		window.addEventListener("devicemotion", handleDeviceMotionEvent, {
			passive: true,
		});
		console.log("DeviceMotionEvent listener added (non-iOS or older iOS).");
		// No immediate way to tell if it's working without waiting for an event.
	} else {
		console.log("DeviceMotionEvent not supported.");
		activeSensorType = null;
	}
}

function initializeFluidWorker() {
	if (window.Worker) {
		console.log("Initializing WASM fluid simulation worker...");
		fluidWorker = new Worker(new URL("./fluid.worker.js", import.meta.url), {
			type: "module",
		});
		fluidWorker.onmessage = (event) => {
			const { type, payload } = event.data;
			switch (type) {
				case "WORKER_READY":
					workerReady = true;
					console.log("Main: Fluid worker signaled READY:", payload);
					updateDynamicInfoDisplay();
					break;
				case "FLUID_STATE_UPDATE":
					if (payload) {
						latestFluidState = payload;
						if (
							beerLiquid &&
							typeof payload.tilt_x_deg === "number" &&
							typeof payload.tilt_z_deg === "number"
						) {
							beerLiquid.style.transform = `rotateZ(-${payload.tilt_z_deg}deg) rotateX(${payload.tilt_x_deg}deg)`;
						}
						updateDynamicInfoDisplay();
					}
					break;
				case "WORKER_ERROR":
					console.error("Main: Error from fluid worker:", payload);
					workerReady = false; // Mark as not ready
					latestFluidState = null;
					updateDynamicInfoDisplay(); // Update display to reflect worker issue
					break;
				default:
					console.log("Main: Message from worker:", event.data);
			}
		};
		fluidWorker.onerror = (error) => {
			console.error(
				"Main: Error in fluid worker instantiation/loading:",
				error,
			);
			workerReady = false;
			latestFluidState = null;
			updateDynamicInfoDisplay();
		};
		fluidWorker.postMessage({ type: "INIT_WORKER" });
	} else {
		console.warn("Web Workers not supported. Cannot run WASM simulation.");
		workerReady = false; // Explicitly set for clarity
	}
}

function processMotionData(x, y, z, source) {
	if (!hasReceivedMotionData) {
		// THIS IS THE CRITICAL POINT: First successful data means we can show the app
		console.log(
			`First valid motion data received from ${source}. Activating app.`,
		);
		if (staticFallbackMessage) staticFallbackMessage.style.display = "none";
		if (appContent) appContent.style.display = "block"; // Or "flex", etc.
		// Glass container is already part of appContent, so it becomes visible too.

		hasReceivedMotionData = true;
	}
	latestSensorData = { x, y, z, source };

	if (workerReady && fluidWorker) {
		fluidWorker.postMessage({
			type: "ACCELEROMETER_DATA",
			payload: { x, y, z },
		});
	} else {
		// If worker isn't ready yet, or not used, we still update the basic sensor info
		updateDynamicInfoDisplay();
	}
}

async function initApp() {
	// At this point, staticFallbackMessage is visible, appContent is hidden.
	// They will be swapped only if processMotionData gets called.

	console.log("Attempting to initialize sensors and simulation...");
	initializeFluidWorker(); // Start worker loading in parallel

	const genericSensorSuccess = await tryGenericSensorAPI();
	if (!genericSensorSuccess && acl === null) {
		// GSA failed early or not supported
		await tryDeviceMotionEvent();
	}
	// If GSA initialized 'acl' but then errored, its own error handler calls tryDeviceMotionEvent.

	// Add a timeout to check if any sensor ever provided data.
	// If not, the static message just stays.
	setTimeout(() => {
		if (!hasReceivedMotionData) {
			console.warn(
				"No motion data received after initialization attempt. Static fallback message will remain visible.",
			);
			// No need to display an error message via JS, the static HTML is the fallback.
			// We can stop the worker if it was started and no sensors are working.
			if (fluidWorker && acl === null && activeSensorType === null) {
				// Check if sensors are truly not active
				console.log(
					"Stopping fluid worker as no motion sensors are available.",
				);
				fluidWorker.terminate();
				fluidWorker = null;
				workerReady = false;
			}
		} else {
			console.log("Application initialized and receiving motion data.");
		}
	}, 5000); // Wait 5 seconds for sensors to potentially connect
}

async function manageWakeLock() {
	if ("wakeLock" in navigator) {
		try {
			wakeLock = await navigator.wakeLock.request("screen");
			console.log("Wake Lock is active!");
			wakeLock.addEventListener("release", () => {
				console.log("Wake Lock was released.");
			});
		} catch (err) {
			console.warn(`Wake Lock request failed: ${err.name}, ${err.message}`);
		}
	} else {
		console.warn("Wake Lock API not supported.");
	}
}

// --- Start the application ---
if (document.readyState === "loading") {
	window.addEventListener("DOMContentLoaded", () => {
		initApp();
		manageWakeLock();
	});
} else {
	initApp();
	manageWakeLock();
}
