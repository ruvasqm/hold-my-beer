"use strict";

/**
 * @file SPH (Smoothed Particle Hydrodynamics) Simulation
 * This file contains the complete implementation for a 2D SPH fluid simulation,
 * including particle physics, grid-based neighbor searching, and Marching Squares
 * for surface rendering.
 */

/**
 * Main function to initialize and start the SPH simulation.
 * It retrieves DOM elements for the canvas and FPS counter, then creates
 * and configures the SPHSimulation instance.
 */
function main() {
	const canvasElement = document.getElementById("simulation");
	const timeElement = document.getElementById("time");

	if (!canvasElement) {
		console.error("Canvas element with ID 'simulation' not found.");
		return;
	}
	if (!timeElement) {
		console.error("Time element with ID 'time' not found.");
		// You might still want to run the simulation without an FPS counter
	}

	// Consider making these parameters configurable, e.g., via a UI or config object
	const simConfig = {
		width: 8, // Simulation domain width (arbitrary units)
		height: 4, // Simulation domain height (arbitrary units)
		divisionsX: 60, // Number of grid divisions along X
		divisionsY: 30, // Number of grid divisions along Y
		kernelParticles: 20, // Target number of particles within a kernel radius (influences h)
		gridBucketCapacity: 2048, // Max particles a grid cell (bucket) can hold
		deltaTime: 0.01, // Simulation time step
		marchingThreshold: 433, // Density threshold for Marching Squares surface
		particleColor: "#0088FF", // Base color for Marching Squares
	};

	const materialProperties = new Material(
		3, // Gas constant (k)
		1.5, // Viscosity (mu)
		998.29, // Rest Density (rho0) - e.g., for water in kg/m^3
		0.728, // Surface tension coefficient (sigma)
		0.001, // Point Damping (for individual particle velocity)
		0.2, // Bounciness (coefficient of restitution for wall collisions)
		0.66, // Restitution (coefficient for inter-particle repulsion on overlap)
	);

	let simulation = new SPHSimulation(
		canvasElement,
		timeElement,
		simConfig.width,
		simConfig.height,
		simConfig.divisionsX,
		simConfig.divisionsY,
		simConfig.kernelParticles,
		simConfig.gridBucketCapacity,
		materialProperties,
		simConfig.deltaTime,
		simConfig.marchingThreshold,
		simConfig.particleColor,
	);
	// The simulation starts itself via its constructor calling this.update()
}

//---------------------------------------------------
// Array Utility Functions
//---------------------------------------------------

/**
 * Creates a 1D array of a given width, initialized with undefined values.
 * @deprecated Consider using `new Array(w)` or `Array(w).fill(defaultValue)` for better clarity.
 * @param {int} w - The width (length) of the array.
 * @returns {Array<any>} A new array of length w.
 */
var Array1D = function (w) {
	// Modern equivalent:
	// return new Array(w);
	// or if you need to initialize (e.g., with 0):
	// return Array(w).fill(0);
	var output = new Array();
	output.length = w; // This creates a sparse array initially
	return output;
};

/**
 * Creates a 2D array (array of arrays) of given width and height, initialized with 0.
 * @deprecated Consider using nested `Array.fill().map()` for a more modern approach.
 * @param {int} w - The width (number of columns) of the 2D array.
 * @param {int} h - The height (number of rows) of the 2D array.
 * @returns {Array<Array<number>>} A new h x w 2D array initialized with zeros.
 */
var Array2D = function (w, h) {
	// Modern equivalent:
	// return Array(h).fill(null).map(() => Array(w).fill(0));
	var outer = new Array();
	outer.length = h;

	for (var y = 0; y < h; y++) {
		var inner = new Array();
		inner.length = w;
		for (var x = 0; x < w; x++) inner[x] = 0;
		outer[y] = inner;
	}
	return outer;
};

//---------------------------------------------------
// Vector Class (2D)
//---------------------------------------------------

/**
 * Represents a 2D vector.
 * Uses Float32Array for potentially better performance with numerical operations.
 * @constructor
 * @param {number} [x=0] - The x-component of the vector.
 * @param {number} [y=0] - The y-component of the vector.
 */
var Vector = function (x, y) {
	this.v = new Float32Array([x === undefined ? 0 : x, y === undefined ? 0 : y]);
};

Vector.prototype = {
	/**
	 * Sets the components of this vector.
	 * @param {number} x - The new x-component.
	 * @param {number} y - The new y-component.
	 * @returns {Vector} This vector, for chaining.
	 */
	set: function (x, y) {
		this.v[0] = x;
		this.v[1] = y;
		return this;
	},

	/**
	 * Copies the components from another vector to this vector.
	 * @param {Vector} v - The vector to copy from.
	 * @returns {Vector} This vector, for chaining.
	 */
	copy: function (v) {
		this.v[0] = v.v[0];
		this.v[1] = v.v[1];
		return this;
	},

	/**
	 * Creates a new Vector instance with the same components as this vector.
	 * @returns {Vector} A new Vector instance (a clone).
	 */
	clone: function () {
		// `v` parameter was unused, removed.
		return new Vector(this.v[0], this.v[1]);
	},

	/**
	 * Adds another vector to this vector.
	 * @param {Vector} v - The vector to add.
	 * @param {Vector} [out=this] - Optional vector to store the result. If not provided, modifies this vector.
	 * @returns {Vector} The resulting vector (out or this).
	 */
	add: function (v, out) {
		if (out === undefined) out = this;
		return out.set(this.v[0] + v.v[0], this.v[1] + v.v[1]);
	},

	/**
	 * Adds a scaled vector to this vector. (this + v*scale)
	 * @param {Vector} v - The vector to scale and add.
	 * @param {number} scale - The scaling factor.
	 * @param {Vector} [out=this] - Optional vector to store the result.
	 * @returns {Vector} The resulting vector (out or this).
	 */
	addScaled: function (v, scale, out) {
		if (out === undefined) out = this;
		return out.set(this.v[0] + v.v[0] * scale, this.v[1] + v.v[1] * scale);
	},

	/**
	 * Subtracts another vector from this vector. (this - v)
	 * @param {Vector} v - The vector to subtract.
	 * @param {Vector} [out=this] - Optional vector to store the result.
	 * @returns {Vector} The resulting vector (out or this).
	 */
	sub: function (v, out) {
		if (out === undefined) out = this;
		return out.set(this.v[0] - v.v[0], this.v[1] - v.v[1]);
	},

	/**
	 * Subtracts a scaled vector from this vector. (this - v*scale)
	 * @param {Vector} v - The vector to scale and subtract.
	 * @param {number} scale - The scaling factor.
	 * @param {Vector} [out=this] - Optional vector to store the result.
	 * @returns {Vector} The resulting vector (out or this).
	 */
	subScaled: function (v, scale, out) {
		if (out === undefined) out = this;
		return out.set(this.v[0] - v.v[0] * scale, this.v[1] - v.v[1] * scale);
	},

	/**
	 * Multiplies this vector by a scalar.
	 * @param {number} s - The scalar value.
	 * @param {Vector} [out=this] - Optional vector to store the result.
	 * @returns {Vector} The resulting vector (out or this).
	 */
	mul: function (s, out) {
		if (out === undefined) out = this;
		return out.set(this.v[0] * s, this.v[1] * s);
	},

	/**
	 * Divides this vector by a scalar.
	 * @param {number} s - The scalar value (must not be zero).
	 * @param {Vector} [out=this] - Optional vector to store the result.
	 * @returns {Vector} The resulting vector (out or this).
	 */
	div: function (s, out) {
		if (out === undefined) out = this;
		// Consider adding a check for s === 0 to prevent division by zero.
		var i = 1 / s;
		return out.set(this.v[0] * i, this.v[1] * i);
	},

	/**
	 * Negates this vector.
	 * @param {Vector} [out=this] - Optional vector to store the result.
	 * @returns {Vector} The resulting vector (out or this).
	 */
	negate: function (out) {
		if (out === undefined) out = this;
		return out.set(-this.v[0], -this.v[1]);
	},

	/**
	 * Adds an offset (x, y) to this vector.
	 * @param {number} x - The x-offset.
	 * @param {number} y - The y-offset.
	 * @param {Vector} [out=this] - Optional vector to store the result.
	 * @returns {Vector} The resulting vector (out or this).
	 */
	offset: function (x, y, out) {
		if (out === undefined) out = this;
		return out.set(this.v[0] + x, this.v[1] + y);
	},

	/**
	 * Calculates the dot product of this vector and another vector.
	 * @param {Vector} v - The other vector.
	 * @returns {number} The dot product.
	 */
	dot: function (v) {
		return this.v[0] * v.v[0] + this.v[1] * v.v[1];
	},

	/**
	 * Calculates the magnitude (length) of this vector.
	 * @returns {number} The magnitude.
	 */
	magnitude: function () {
		return Math.sqrt(this.v[0] * this.v[0] + this.v[1] * this.v[1]);
	},

	/**
	 * Calculates the squared magnitude of this vector.
	 * (Often used for performance as it avoids a square root).
	 * @returns {number} The squared magnitude.
	 */
	magnitudeSqr: function () {
		return this.v[0] * this.v[0] + this.v[1] * this.v[1];
	},

	/**
	 * Normalizes this vector (makes its magnitude 1).
	 * If the magnitude is zero, the vector remains unchanged (or becomes [0,0] depending on `mul` behavior with NaN/Infinity).
	 * @param {Vector} [out=this] - Optional vector to store the result.
	 * @returns {Vector} The resulting normalized vector (out or this).
	 */
	normalize: function (out) {
		if (out === undefined) out = this;
		var mag = this.magnitude();
		// Check for zero magnitude to avoid division by zero
		if (mag > 1e-9) {
			// Using a small epsilon
			return this.mul(1.0 / mag, out);
		} else {
			return out.set(0, 0); // Or handle as an error, or leave as is
		}
	},

	/**
	 * Computes a vector perpendicular to this vector (rotated 90 degrees clockwise).
	 * Modifies `out` or `this` vector.
	 * @param {Vector} [out=this] - Optional vector to store the result.
	 * @returns {Vector} The `out` vector or `this` vector with perpendicular components.
	 *                   Original code returned `this` even if `out` was provided, which is unconventional.
	 *                   Corrected to return `out` if provided, otherwise `this`.
	 */
	perpendicular: function (out) {
		if (out === undefined) out = this;
		var x = this.v[0]; // Store original x to avoid using modified value
		out.set(this.v[1], -x);
		return out;
	},

	/**
	 * Linearly interpolates between this vector and another vector.
	 * @param {Vector} v - The target vector to interpolate towards.
	 * @param {number} t - The interpolation factor (0.0 to 1.0).
	 * @param {Vector} [out=this] - Optional vector to store the result.
	 * @returns {Vector} The resulting interpolated vector (out or this).
	 */
	lerp: function (v, t, out) {
		if (out === undefined) out = this;
		return out.set(
			this.v[0] + (v.v[0] - this.v[0]) * t,
			this.v[1] + (v.v[1] - this.v[1]) * t,
		);
	},

	/**
	 * Calculates the angle of this vector in radians (relative to the positive X-axis).
	 * Note: `Math.atan2` typically takes `(y, x)`. Here it's `(x,y)`, which might be intentional
	 * if the coordinate system is different (e.g. y-axis pointing "north").
	 * Standard angle (counter-clockwise from +X): `Math.atan2(this.v[1], this.v[0])`
	 * @returns {number} The angle in radians.
	 */
	angle: function () {
		// Standard atan2(y,x) for angle from positive x-axis, counter-clockwise
		// return Math.atan2(this.v[1], this.v[0]);
		// Current implementation: Math.atan2(x,y) - this will give angle from positive y-axis, clockwise.
		// Assuming this is intentional for the simulation's coordinate system.
		return Math.atan2(this.v[0], this.v[1]);
	},

	/**
	 * Returns a string representation of the vector.
	 * @returns {string} String in the format "x, y".
	 */
	toString: function () {
		return this.v[0] + ", " + this.v[1];
	},
};

//---------------------------------------------------
// Particle Class
//---------------------------------------------------

/**
 * Represents a single particle in the SPH simulation.
 * @constructor
 * @param {number} id - A unique identifier for the particle.
 * @param {number} x - Initial x-position.
 * @param {number} y - Initial y-position.
 */
var Particle = function (id, x, y) {
	/** @type {number} Unique identifier for the particle. */
	this.id = id;
	/** @type {boolean} Whether the particle is currently active in the simulation. */
	this.alive = false;
	/** @type {Vector} Current position of the particle. */
	this.position = new Vector(x, y);
	/** @type {Vector} Position of the particle in the previous time step. */
	this.prevPosition = new Vector(x, y);
	/** @type {Vector} Current velocity of the particle. */
	this.velocity = new Vector(0, 0);
	/** @type {Vector} Current acceleration of the particle (typically forces/density). */
	this.acceleration = new Vector(0, 0); // Note: Not directly used in typical SPH integration, forces are used.
	/** @type {Vector} Sum of forces acting on the particle. */
	this.forces = new Vector(0, 0);
	/** @type {Vector} Surface normal vector, used for surface tension. */
	this.normal = new Vector(0, 0);
	/** @type {Vector} Accumulated restitution displacement vector for resolving overlaps. */
	this.restitution = new Vector(0, 0);
	/** @type {number} Count of overlaps contributing to restitution. */
	this.restCount = 0;
	/** @type {number} Color field value, used for surface tension and visualization. */
	this.color = 0;
	/** @type {number} Computed density at the particle's position. */
	this.density = 0;
	/** @type {number} Computed pressure at the particle's position. */
	this.pressure = 0;
};

//---------------------------------------------------
// Material Class
//---------------------------------------------------

/**
 * Defines the physical properties of the fluid material.
 * @constructor
 * @param {number} gasConstant - Gas constant (k) for the equation of state (P = k(rho - rho0)).
 * @param {number} viscosityMu - Viscosity coefficient (mu).
 * @param {number} restDensity - Rest density (rho0) of the fluid.
 * @param {number} sigma - Surface tension coefficient.
 * @param {number} pointDamping - Damping factor applied to particle velocity (simulates energy loss).
 * @param {number} bouncyness - Coefficient of restitution for collisions with boundaries (0-1).
 * @param {number} restitution - Coefficient for inter-particle corrective impulses when they overlap.
 */
var Material = function (
	gasConstant,
	viscosityMu,
	restDensity,
	sigma,
	pointDamping,
	bouncyness,
	restitution,
) {
	/** @type {number} Mass of a single particle. Calculated later based on total particles and area. */
	this.mass = 0;
	/** @type {number} Gas constant (k). */
	this.gasConstant = gasConstant;
	/** @type {number} Viscosity coefficient (mu). */
	this.viscosityMu = viscosityMu;
	/** @type {number} Rest density (rho0). */
	this.restDensity = restDensity;
	/** @type {number} Surface tension coefficient (sigma). */
	this.sigma = sigma;
	/** @type {number} Damping factor for particle velocity. */
	this.pointDamping = pointDamping;
	/** @type {number} Bounciness for wall collisions. */
	this.bouncyness = bouncyness;
	/** @type {number} Restitution for inter-particle overlap. */
	this.restitution = restitution;
};

//---------------------------------------------------
// Bucket Class (for Spatial Grid)
//---------------------------------------------------

/**
 * A bucket to store particle IDs within a grid cell for spatial hashing.
 * @constructor
 * @param {number} capacity - The maximum number of particle IDs this bucket can hold.
 */
var Bucket = function (capacity) {
	/** @type {Array<number>} Array to store particle IDs. */
	this.values = Array1D(capacity); // Initializes with undefined elements
	/** @type {number} Current number of particle IDs in the bucket. */
	this.count = 0;
	/** @type {number} Maximum capacity of the bucket. */
	this.capacity = capacity;
};

/**
 * Clears the bucket by resetting its count to 0.
 * @returns {Bucket} This bucket, for chaining.
 */
Bucket.prototype.clear = function () {
	this.count = 0;
	return this;
};

/**
 * Adds a particle ID to the bucket if there is space.
 * @param {number} id - The particle ID to add.
 * @returns {Bucket} This bucket, for chaining.
 */
Bucket.prototype.add = function (id) {
	if (this.count < this.capacity) {
		this.values[this.count] = id;
		this.count++;
	} else {
		// console.warn("Bucket capacity reached. Particle not added."); // Optional: for debugging
	}
	return this;
};

/**
 * Iterates over the particle IDs in the bucket and calls a callback function.
 * Iterates in reverse order (which can sometimes be beneficial for removal, though not used here).
 * @param {any} data - Arbitrary data to pass as the first argument to the callback.
 * @param {function(any, number): void} callback - The function to call for each particle ID.
 *                                                 Receives `data` and the particle `id`.
 */
Bucket.prototype.forEach = function (data, callback) {
	for (var i = this.count - 1; i >= 0; i--) {
		callback(data, this.values[i]);
	}
};

//---------------------------------------------------
// Grid Class (Spatial Hashing)
//---------------------------------------------------

/**
 * A 2D grid for spatial hashing, used to efficiently find neighboring particles.
 * Divides the simulation domain into cells (buckets).
 * @constructor
 * @param {number} width - Total width of the simulation domain.
 * @param {number} height - Total height of the simulation domain.
 * @param {number} ndivsX - Number of divisions (cells) along the X-axis.
 * @param {number} ndivsY - Number of divisions (cells) along the Y-axis.
 * @param {number} capacity - Capacity of each bucket in the grid.
 */
var Grid = function (width, height, ndivsX, ndivsY, capacity) {
	/** @type {number} Total width of the simulation domain. */
	this.width = width;
	/** @type {number} Total height of the simulation domain. */
	this.height = height;
	/** @type {number} Number of grid cells along the X-axis. */
	this.ndivsX = ndivsX;
	/** @type {number} Number of grid cells along the Y-axis. */
	this.ndivsY = ndivsY;

	/** @type {number} Width of a single grid cell. */
	this.gridSizeX = this.width / this.ndivsX;
	/** @type {number} Height of a single grid cell. */
	this.gridSizeY = this.height / this.ndivsY;

	/** @type {Array<Array<Bucket>>} 2D array of buckets representing the grid cells. */
	this.buckets = Array2D(this.ndivsX, this.ndivsY); // Note: Array2D creates w,h but used as h,w (y,x)

	for (var y = 0; y < this.ndivsY; y++) {
		for (var x = 0; x < this.ndivsX; x++) {
			this.buckets[y][x] = new Bucket(capacity);
		}
	}
};

/**
 * Clears all buckets in the grid.
 * @returns {Grid} This grid, for chaining.
 */
Grid.prototype.clear = function () {
	for (var y = 0; y < this.ndivsY; y++) {
		for (var x = 0; x < this.ndivsX; x++) {
			this.buckets[y][x].clear();
		}
	}
	return this;
};

/**
 * Adds a value (typically a particle ID) to the appropriate grid cell based on position.
 * @param {Vector} position - The position used to determine the grid cell.
 * @param {number} value - The value (e.g., particle ID) to add.
 * @returns {Grid} This grid, for chaining.
 */
Grid.prototype.add = function (position, value) {
	// Determine grid coordinates.
	var x = Math.floor(position.v[0] / this.gridSizeX);
	var y = Math.floor(position.v[1] / this.gridSizeY);

	// Clamp to domain to prevent out-of-bounds errors
	if (x < 0) x = 0;
	if (y < 0) y = 0;
	if (x >= this.ndivsX) x = this.ndivsX - 1;
	if (y >= this.ndivsY) y = this.ndivsY - 1;

	// Add to bucket.
	this.buckets[y][x].add(value);
	return this;
};

/**
 * Iterates over particles in grid cells that are within a given radius of a position.
 * @param {any} data - Arbitrary data to pass to the callback.
 * @param {Vector} position - The center position of the search area.
 * @param {number} radius - The search radius.
 * @param {function(any, number): void} callback - The function to call for each particle ID found.
 *                                                 Receives `data` and the particle `id`.
 * @returns {Grid} This grid, for chaining.
 */
Grid.prototype.forEachInRange = function (data, position, radius, callback) {
	// Determine cell boundaries for the search range
	var minX = Math.floor((position.v[0] - radius) / this.gridSizeX);
	var minY = Math.floor((position.v[1] - radius) / this.gridSizeY);
	var maxX = Math.floor((position.v[0] + radius) / this.gridSizeX);
	var maxY = Math.floor((position.v[1] + radius) / this.gridSizeY);

	// Clamp to domain.
	if (minX < 0) minX = 0;
	if (minY < 0) minY = 0;
	if (maxX >= this.ndivsX) maxX = this.ndivsX - 1;
	if (maxY >= this.ndivsY) maxY = this.ndivsY - 1;

	// For each bucket in the determined range...
	for (var y = minY; y <= maxY; y++) {
		for (var x = minX; x <= maxX; x++) {
			this.buckets[y][x].forEach(data, callback);
		}
	}
	return this;
};

//---------------------------------------------------
// SPHSimulation Class
//---------------------------------------------------

/**
 * Manages the entire SPH simulation, including particles, grid, physics calculations, and rendering.
 * @constructor
 * @param {HTMLCanvasElement} canvas - The HTML canvas element for rendering.
 * @param {HTMLElement} time - The HTML element to display timing information (e.g., FPS or update time).
 * @param {number} width - Simulation domain width (in simulation units).
 * @param {number} height - Simulation domain height (in simulation units).
 * @param {number} ndivsX - Number of grid divisions along the X-axis for spatial hashing.
 * @param {number} ndivsY - Number of grid divisions along the Y-axis for spatial hashing.
 * @param {number} kernelParticles - Target number of particles within the smoothing kernel radius.
 *                                   This influences the calculation of the kernel radius `h`.
 * @param {number} capacity - Maximum capacity of each grid bucket.
 * @param {Material} material - The material properties for the fluid.
 * @param {number} deltaTime - The time step for each simulation update (e.g., 0.01 seconds).
 * @param {number} marchingThreshold - Density threshold for the Marching Squares algorithm.
 * @param {string} color - Base color for the Marching Squares rendering.
 */
var SPHSimulation = function (
	canvas,
	time,
	width,
	height,
	ndivsX,
	ndivsY,
	kernelParticles,
	capacity,
	material,
	deltaTime,
	marchingThreshold,
	color,
) {
	/** @type {HTMLCanvasElement} The canvas element. */
	this.canvas = canvas;
	/** @type {CanvasRenderingContext2D} The 2D rendering context of the canvas. */
	this.context = canvas.getContext("2d");
	/** @type {HTMLElement} Element to display timing info. */
	this.time = time; // Can be null if not provided in main

	/** @type {number} Simulation domain width. */
	this.width = width;
	/** @type {number} Simulation domain height. */
	this.height = height;

	/** @type {number} Scaling factor from simulation units to canvas pixels (X-axis). */
	this.scaleX = this.canvas.width / this.width;
	/** @type {number} Scaling factor from simulation units to canvas pixels (Y-axis). */
	this.scaleY = this.canvas.height / this.height;

	/** @type {number} Number of grid cells along X. */
	this.ndivsX = ndivsX;
	/** @type {number} Number of grid cells along Y. */
	this.ndivsY = ndivsY;
	/** @type {number} Width of one grid cell in simulation units. */
	this.gridSizeX = this.width / this.ndivsX;
	/** @type {number} Height of one grid cell in simulation units. */
	this.gridSizeY = this.height / this.ndivsY;

	/** @type {Material} Material properties of the fluid. */
	this.material = material;
	/** @type {number} Target number of neighbors for kernel radius calculation. */
	this.kernelParticles = kernelParticles;
	/** @type {number} Simulation time step. */
	this.deltaTime = deltaTime;

	// Determine optimal simulation parameters
	const area = this.width * this.height;
	// Number of particles based on grid density - somewhat arbitrary, adjust as needed
	this.numParticles = Math.pow((ndivsX + ndivsY) / 2 + 1, 2);
	// Particle mass: total mass (rho0 * area) / numParticles
	this.material.mass = (this.material.restDensity * area) / this.numParticles;
	// Kernel radius (h): Derived to enclose `kernelParticles` on average, assuming uniform distribution.
	// Area of circle PI*h^2. Particle density N/Area. So, N_kernel = (N/Area_total) * PI*h^2
	// h = sqrt(N_kernel * Area_total / (N * PI))
	this.kernelRadius = Math.sqrt(
		(this.kernelParticles * area) / (this.numParticles * Math.PI),
	);

	/** @type {Array<Particle>} Array holding all particles in the simulation. */
	this.particles = Array1D(this.numParticles); // Initialize with particle objects
	/** @type {Grid} Spatial grid for neighbor searching. */
	this.grid = new Grid(
		this.width,
		this.height,
		this.ndivsX,
		this.ndivsY,
		capacity,
	);
	/** @type {MarchingSquares} Instance for rendering the fluid surface. */
	this.marching = new MarchingSquares(
		this.width,
		this.height,
		this.ndivsX,
		this.ndivsY,
		marchingThreshold,
		color,
	);

	// Initialize particles
	for (var i = 0; i < this.numParticles; i++) {
		// Initial particle placement - a block of fluid
		var x = 0.25 * this.width + (i % this.ndivsX) * this.gridSizeX * 0.5;
		var y =
			0.125 * this.height +
			Math.floor(i / this.ndivsX) * this.gridSizeY * 0.25 +
			0.5; // Added a small offset
		this.particles[i] = new Particle(i, x, y);
	}

	// Precompute SPH kernel constants and store useful references.
	/** @type {number} Squared kernel radius, for performance. */
	this.kernelRadiusSqr = Math.pow(this.kernelRadius, 2);

	// These are standard SPH smoothing kernel normalization constants.
	// W_poly6(r,h) = (315 / (64 * PI * h^9)) * (h^2 - r^2)^3
	/** @type {number} Normalization constant for the Poly6 smoothing kernel (for density). */
	this.wPoly6Scalar = 315 / (64 * Math.PI * Math.pow(this.kernelRadius, 9));
	// grad(W_poly6) = -(945 / (32 * PI * h^9)) * (h^2 - r^2)^2 * r_vec
	/** @type {number} Normalization constant for the gradient of the Poly6 kernel. */
	this.wPoly6GradScalar =
		-945 / (32 * Math.PI * Math.pow(this.kernelRadius, 9));
	// laplacian(W_poly6) often used for color field in surface tension.
	// This seems to be a simplified or different form. Typical Poly6 Laplacian is also complex.
	/** @type {number} Factor for Poly6 Laplacian calculation (related to color field). */
	this.wPoly6LaplacianScalar = 3 * Math.pow(this.kernelRadius, 2); // This seems unusual, usually involves h^-9 term too.
	// Standard: -945 / (32 * PI * h^9) * (h^2 - r^2) * (3h^2 - 7r^2)

	// W_spiky(r,h) = (15 / (PI * h^6)) * (h - r)^3
	// grad(W_spiky) = -(45 / (PI * h^6)) * (h - r)^2 * (r_vec / r)  (for pressure)
	/** @type {number} Normalization constant for the gradient of the Spiky kernel (for pressure forces). */
	this.wSpikyGradScalar = -45 / (Math.PI * Math.pow(this.kernelRadius, 6));

	// W_viscosity(r,h) = (15 / (2 * PI * h^3)) * (-r^3/(2h^3) + r^2/h^2 + h/(2r) -1)
	// laplacian(W_viscosity) = (45 / (PI * h^6)) * (h - r) (for viscosity forces)
	/** @type {number} Normalization constant for the Laplacian of the Viscosity kernel. */
	this.wViscosityLaplacianScalar =
		45 / (Math.PI * Math.pow(this.kernelRadius, 6));

	/** @type {function} Bound `update` method for `requestAnimationFrame`. */
	this.loopCallback = this.update.bind(this);

	// Auxiliary vectors to avoid repeated allocations in loops
	/** @type {Vector} Auxiliary vector for general calculations. */
	this.vaux = new Vector(0, 0);
	/** @type {Vector} Auxiliary vector for gradient calculations. */
	this.gradaux = new Vector(0, 0);
	/** @type {Vector} Auxiliary vector for relative velocity calculations. */
	this.vrelaux = new Vector(0, 0);

	/** @type {number} Threshold for surface normal magnitude to apply surface tension. */
	this.threshold =
		Math.sqrt(this.material.restDensity / this.kernelParticles) / 7; // Heuristic
	/** @type {number} Visual radius of particles for collision and rendering. */
	this.radii = this.kernelRadius / 2; // Often related to h, can be visual only or for collision.

	// Other scene vars.
	/** @type {number} Number of currently active particles. */
	this.numAlive = 0;

	// Gravity constant
	/** @const @type {number} Acceleration due to gravity. */
	this.GRAVITY_ACCELERATION = 9.81;

	// Start loop
	this.update();
};

// SPH Kernel Functions: These functions define how particle properties are "smoothed"
// over a neighborhood. `h` is the kernelRadius.

/**
 * Poly6 smoothing kernel function. W_poly6(r,h) = scalar * (h^2 - r^2)^3.
 * Used for density estimation.
 * @param {number} rSqr - Squared distance between two particles (r^2).
 * @param {Vector} [offset] - The offset vector (pi - pj). Not directly used in this specific formula,
 *                            but often passed along. (Parameter name might be misleading here as rSqr is the key)
 * @returns {number} The kernel weight.
 */
SPHSimulation.prototype.wPoly6 = function (rSqr, offset) {
	// Ensure rSqr is within kernel support [0, h^2]
	if (rSqr < 0 || rSqr > this.kernelRadiusSqr) return 0;
	var dif = this.kernelRadiusSqr - rSqr; // (h^2 - r^2)
	return this.wPoly6Scalar * dif * dif * dif;
};

/**
 * Gradient of the Poly6 smoothing kernel. grad(W_poly6).
 * Used for calculating the color field normal (for surface tension).
 * @param {number} r - Distance between particles.
 * @param {number} rSqr - Squared distance (r^2).
 * @param {Vector} offset - The vector from particle j to particle i (pi - pj).
 * @param {Vector} out - Vector to store the resulting gradient.
 * @returns {Vector} The gradient vector `out`.
 */
SPHSimulation.prototype.wPoly6Grad = function (r, rSqr, offset, out) {
	if (rSqr > this.kernelRadiusSqr || rSqr < 1e-8) {
		// Check r is not zero and within support
		return out.set(0, 0);
	}
	// grad(W_poly6) = C * (h^2 - r^2)^2 * (-2 * offset_vec)
	// The scalar here pre-multiplies some terms.
	// Standard: wPoly6GradScalar * (h^2 - r^2)^2 * offset
	// scalar is C_grad = -945 / (32 * PI * h^9)
	// (h^2 - r^2)^2
	var difSq = (this.kernelRadiusSqr - rSqr) * (this.kernelRadiusSqr - rSqr);
	// result = scalar * (h^2 - r^2)^2 * offset (offset is (pi-pj))
	// Multiplied by `offset` not `-offset` because typically force is F_i = - SUM m_j ... grad W_ij
	return offset.mul(this.wPoly6GradScalar * difSq, out);
};

/**
 * Laplacian of the Poly6 smoothing kernel. laplacian(W_poly6).
 * Used for calculating the color field value for surface tension.
 * Standard: L(W_poly6) = C_lap * (h^2-r^2) * (3h^2 - 7r^2) or ( (h^2-r^2) * (r^2 - 3/4(h^2-r^2)) )
 * The formula here: scalar_grad * ( (h^2-r^2) * (scalar_lap - 7*r^2) ) is unusual.
 * Let's assume `this.wPoly6LaplacianScalar` is (3h^2) based on its definition.
 * Then it becomes: wPoly6GradScalar * (h^2-r^2) * (3h^2 - 7r^2) which is the standard form.
 * @param {number} r - Distance between particles.
 * @param {number} rSqr - Squared distance (r^2).
 * @param {Vector} [offset] - The offset vector. Not directly used here for scalar result.
 * @returns {number} The Laplacian value.
 */
SPHSimulation.prototype.wPoly6Laplacian = function (r, rSqr, offset) {
	if (rSqr > this.kernelRadiusSqr || rSqr < 1e-8) return 0;
	var h_sq_minus_r_sq = this.kernelRadiusSqr - rSqr; // (h^2 - r^2)
	// scalar_grad * (h^2-r^2) * ( (3*h^2) - 7r^2)
	return (
		this.wPoly6GradScalar *
		h_sq_minus_r_sq *
		(this.wPoly6LaplacianScalar - 7 * rSqr)
	);
};

/**
 * Gradient of the Spiky smoothing kernel. grad(W_spiky).
 * Used for pressure force calculation. grad(W_spiky) = C_spiky_grad * (h-r)^2 * (offset/r)
 * @param {number} r - Distance between particles.
 * @param {number} rSqr - Squared distance (r^2). (unused, r is sufficient)
 * @param {Vector} offset - The vector from particle j to particle i (pi - pj).
 * @param {Vector} out - Vector to store the resulting gradient.
 * @returns {Vector} The gradient vector `out`.
 */
SPHSimulation.prototype.wSpikyGrad = function (r, rSqr, offset, out) {
	if (r > this.kernelRadius || r < 1e-6) {
		// Check r is not zero and within support
		return out.set(0, 0);
	}
	// grad(W_spiky) = C_spiky_grad * (h-r)^2 * (offset_vec / r)
	// C_spiky_grad = -45 / (PI * h^6)
	// scalarFactor = C_spiky_grad * (h-r)^2 / r
	var h_minus_r = this.kernelRadius - r;
	var scalarFactor = (this.wSpikyGradScalar * h_minus_r * h_minus_r) / r;
	return offset.mul(scalarFactor, out); // offset * scalarFactor
};

/**
 * Laplacian of the Viscosity smoothing kernel. laplacian(W_visc).
 * Used for viscosity force calculation. L(W_visc) = C_visc_lap * (h-r)
 * @param {number} r - Distance between particles.
 * @param {Vector} [offset] - The offset vector. Not directly used here for scalar result.
 * @returns {number} The Laplacian value.
 */
SPHSimulation.prototype.wViscosityLaplacian = function (r, offset) {
	if (r > this.kernelRadius || r < 1e-6) return 0;
	// L(W_visc) = C_visc_lap * (h-r)
	// C_visc_lap = 45 / (PI * h^6)
	return this.wViscosityLaplacianScalar * (this.kernelRadius - r);
};

/**
 * Updates the spatial grid with current particle positions and resets particle properties
 * that are accumulated per time step (forces, density, etc.).
 * This is the first step in the SPH algorithm's main loop.
 */
SPHSimulation.prototype.updateNeighbors = function () {
	this.grid.clear(); // Clear all particle IDs from grid buckets

	for (var i = 0; i < this.numParticles; i++) {
		// Iterate up to numParticles, not numParticles-1
		var pi = this.particles[i];

		if (pi.alive) {
			// Add particle to the spatial grid for efficient neighbor searching.
			this.grid.add(pi.position, i);

			// Reset per-step accumulated values.
			pi.forces.set(0, 0);
			pi.normal.set(0, 0);
			pi.restitution.set(0, 0);
			pi.restCount = 0;
			pi.density = 0;
			pi.pressure = 0;
			pi.color = 0; // Color field for surface tension
		}
	}
};

/**
 * Calculates the density and pressure for each active particle.
 * Density is computed by summing contributions from neighboring particles using the Poly6 kernel.
 * Pressure is then derived from density using an equation of state (P = k * (rho - rho_0)).
 */
SPHSimulation.prototype.updateDensities = function () {
	// Update density for each particle
	for (var i = 0; i < this.numParticles; i++) {
		var pi = this.particles[i];

		if (pi.alive) {
			// Each particle contributes its own mass to its density via W(0).
			// W_poly6(r=0,h) = scalar * (h^2 - 0)^3 = scalar * h^6
			// Or, using the rSqr variant: W_poly6(rSqr=0) = scalar * (h^2 - 0)^3
			pi.density += this.material.mass * this.wPoly6(0, null); // offset is not used by this wPoly6

			// --- Loop unrolled from grid.forEachInRange for potential performance ---
			// This block iterates through neighboring cells and particles within them.
			var minX = Math.floor(
				(pi.position.v[0] - this.kernelRadius) / this.gridSizeX,
			);
			var minY = Math.floor(
				(pi.position.v[1] - this.kernelRadius) / this.gridSizeY,
			);
			var maxX = Math.floor(
				(pi.position.v[0] + this.kernelRadius) / this.gridSizeX,
			);
			var maxY = Math.floor(
				(pi.position.v[1] + this.kernelRadius) / this.gridSizeY,
			);

			if (minX < 0) minX = 0;
			if (minY < 0) minY = 0;
			if (maxX >= this.ndivsX) maxX = this.ndivsX - 1;
			if (maxY >= this.ndivsY) maxY = this.ndivsY - 1;

			for (var y = minY; y <= maxY; y++) {
				for (var x = minX; x <= maxX; x++) {
					var bucket = this.grid.buckets[y][x];
					for (var k = 0; k < bucket.count; k++) {
						// Iterate forward is fine
						var j = bucket.values[k];

						// Avoid self-interaction and double counting (j > i ensures each pair is processed once)
						if (j > i) {
							// Only consider pj if its index is greater than pi's
							var pj = this.particles[j];
							if (!pj.alive) continue; // Skip inactive particles

							// offset = pi.position - pj.position
							pi.position.sub(pj.position, this.vaux);
							var rSqr = this.vaux.magnitudeSqr();

							if (rSqr <= this.kernelRadiusSqr && rSqr > 1e-12) {
								// Check within kernel, avoid rSqr=0
								var w = this.wPoly6(rSqr, this.vaux);
								pi.density += this.material.mass * w;
								pj.density += this.material.mass * w; // Symmetrically add to pj's density
							}
						}
					}
				}
			}
			// --- End of unrolled loop ---
		}
	}

	// Update pressure based on the new densities
	for (var i = 0; i < this.numParticles; i++) {
		var pi = this.particles[i];
		if (pi.alive) {
			// Equation of State: P = k * (rho - rho_0)
			// Ensure pressure is not negative (tension instability)
			pi.pressure = Math.max(
				0,
				this.material.gasConstant * (pi.density - this.material.restDensity),
			);
		}
	}
};

/**
 * Calculates internal forces (pressure, viscosity, surface tension-related normals and color field)
 * acting on each particle due to its neighbors.
 */
SPHSimulation.prototype.updateInternalForces = function () {
	for (var i = 0; i < this.numParticles; i++) {
		// Iterate all particles
		var pi = this.particles[i];

		if (pi.alive) {
			// --- Loop unrolled from grid.forEachInRange for potential performance ---
			var minX = Math.floor(
				(pi.position.v[0] - this.kernelRadius) / this.gridSizeX,
			);
			var minY = Math.floor(
				(pi.position.v[1] - this.kernelRadius) / this.gridSizeY,
			);
			var maxX = Math.floor(
				(pi.position.v[0] + this.kernelRadius) / this.gridSizeX,
			);
			var maxY = Math.floor(
				(pi.position.v[1] + this.kernelRadius) / this.gridSizeY,
			);

			if (minX < 0) minX = 0;
			if (minY < 0) minY = 0;
			if (maxX >= this.ndivsX) maxX = this.ndivsX - 1;
			if (maxY >= this.ndivsY) maxY = this.ndivsY - 1;

			for (var y = minY; y <= maxY; y++) {
				for (var x = minX; x <= maxX; x++) {
					var bucket = this.grid.buckets[y][x];
					for (var k = 0; k < bucket.count; k++) {
						var j = bucket.values[k];

						if (j > i) {
							// Process each pair (i,j) once where j > i
							var pj = this.particles[j];
							if (!pj.alive) continue;

							// offset_ij = pi.position - pj.position
							pi.position.sub(pj.position, this.vaux);
							var rSqr = this.vaux.magnitudeSqr();

							if (rSqr <= this.kernelRadiusSqr && rSqr > 1e-12) {
								// Within kernel, r > epsilon
								var r = Math.sqrt(rSqr);

								// --- Pressure Force ---
								// F_pressure_i = - SUM_j m_j * (P_i/rho_i^2 + P_j/rho_j^2) * grad(W_spiky_ij)
								// The actual term is (P_j + P_i) / 2. Here it's P_i and P_j used for their respective contributions.
								// The expression (P_i/rho_i^2 + P_j/rho_j^2) is common for symmetric pressure force.
								// However, the code uses:
								// pressAuxM = (pi.pressure + pj.pressure) * 0.5 (Average pressure)
								// pressAuxI = (this.material.mass / pj.density) * pressAuxM -> for pi's force
								// pressAuxJ = (this.material.mass / pi.density) * pressAuxM -> for pj's force
								// This seems to be distributing mass_i/rho_i for pj and mass_j/rho_j for pi.
								// Standard formulation: - m * (P_i/rho_i^2 + P_j/rho_j^2) * gradW_ij
								// Or: -m * (P_i+P_j)/(2*rho_i*rho_j) * gradW_ij (if m_i=m_j, rho_i ~ rho_j)
								// Let's assume the formula is intentional:
								// Force on pi from pj: - m_j * ( (P_i+P_j)/2 ) / rho_j * gradW_ij
								// Force on pj from pi: + m_i * ( (P_i+P_j)/2 ) / rho_i * gradW_ij (gradW_ji = -gradW_ij)
								var avgPressure = (pi.pressure + pj.pressure) * 0.5;
								var pressTermFor_pi =
									(this.material.mass / pj.density) * avgPressure; // Corresponds to m_j * P_avg / rho_j
								var pressTermFor_pj =
									(this.material.mass / pi.density) * avgPressure; // Corresponds to m_i * P_avg / rho_i

								this.wSpikyGrad(r, rSqr, this.vaux, this.gradaux); // gradaux = grad(W_spiky(pi-pj))
								pi.forces.subScaled(this.gradaux, pressTermFor_pi); // F_pi -= gradW * term_for_pi
								pj.forces.addScaled(this.gradaux, pressTermFor_pj); // F_pj += gradW * term_for_pj (Newton's 3rd law)

								// --- Viscosity Force ---
								// F_viscosity_i = SUM_j m_j * mu * (v_j - v_i) / rho_j * laplacian(W_visc_ij)
								// Here, a symmetric form is used.
								// viscLap = mu * laplacian(W_visc)
								var viscLap =
									this.material.viscosityMu *
									this.wViscosityLaplacian(r, this.vaux);
								// viscAuxI = (m_j / rho_j) * viscLap (if using rho_j for particle i's force calc)
								// The code uses: (m / pi.density) for pi, (m / pj.density) for pj
								var viscTermFor_pi =
									(this.material.mass / pi.density) * viscLap;
								var viscTermFor_pj =
									(this.material.mass / pj.density) * viscLap;

								// vrel = pj.velocity - pi.velocity
								pj.velocity.sub(pi.velocity, this.vrelaux);
								pi.forces.addScaled(this.vrelaux, viscTermFor_pi); // F_pi += v_rel * term_for_pi
								pj.forces.subScaled(this.vrelaux, viscTermFor_pj); // F_pj -= v_rel * term_for_pj

								// --- Surface Normal (using gradient of color field) ---
								// n_i = SUM_j (m_j / rho_j) * grad(W_poly6_ij)
								var normTermFor_pi = this.material.mass / pj.density; // m_j / rho_j
								var normTermFor_pj = this.material.mass / pi.density; // m_i / rho_i
								this.wPoly6Grad(r, rSqr, this.vaux, this.gradaux); // gradaux = grad(W_poly6(pi-pj))
								pi.normal.addScaled(this.gradaux, normTermFor_pi); // normal_pi += gradW * term_for_pi
								pj.normal.subScaled(this.gradaux, normTermFor_pj); // normal_pj -= gradW * term_for_pj (gradW_ji = -gradW_ij)

								// --- Color Field (Laplacian of smoothing kernel) ---
								// c_i = SUM_j (m_j / rho_j) * laplacian(W_poly6_ij)
								var colorLapVal = this.wPoly6Laplacian(r, rSqr, this.vaux); // Laplacian value
								pi.color += colorLapVal * normTermFor_pi; // Using same normTerm as above (m_j/rho_j)
								pj.color += colorLapVal * normTermFor_pj; // Using same normTerm (m_i/rho_i)

								// --- Restitution Force (Inter-particle repulsion for overlap) ---
								// This is a simple spring-like repulsion if particles get too close.
								// `this.radii` seems to be particle's actual radius for this collision.
								var desiredSeparation = this.radii * 2; // If particles are spheres, this is when they touch
								var currentSeparation = r;
								var penetrationDepth = desiredSeparation - currentSeparation;

								if (penetrationDepth > 0 && r > 1e-6) {
									// If overlapping
									// Apply a displacement proportional to penetration, along the offset vector
									// scaledOffset = (offset / r) * penetrationDepth * some_stiffness (implicit)
									// The `restitution` vector accumulates these corrective displacements.
									// The scaling `penetrationDepth / r` normalizes offset and then scales by depth.
									// Effectively pushes particles apart along line connecting centers.
									var scale = penetrationDepth / r; // ( (2*radii - r) / r )
									pi.restitution.addScaled(this.vaux, scale); // pi moves along vaux (pi-pj)
									pj.restitution.subScaled(this.vaux, scale); // pj moves against vaux
									pi.restCount++;
									pj.restCount++;
								}
							}
						}
					}
				}
			}
			// --- End of unrolled loop ---
		}
	}
};

/**
 * Applies external forces like gravity and surface tension.
 * Also applies velocity damping.
 */
SPHSimulation.prototype.updateExternalForces = function () {
	for (var i = 0; i < this.numParticles; i++) {
		var pi = this.particles[i];

		if (pi.alive) {
			// --- Surface Tension Force ---
			// F_surface_tension_i = -sigma * c_i * n_i (if |n_i| > threshold)
			// sigma: surface tension coefficient
			// c_i: color field (Laplacian of W_poly6)
			// n_i: surface normal (gradient of W_poly6)
			var normalMagnitude = pi.normal.magnitude();

			if (normalMagnitude > this.threshold) {
				// F_st = -sigma * color_laplacian * (normal_vector / normal_magnitude)
				var surfaceTensionForceScale =
					(-this.material.sigma * pi.color) / normalMagnitude;
				pi.forces.addScaled(pi.normal, surfaceTensionForceScale); // Add F_st to total forces
				// pi.normal.div(normalMagnitude); // Normalize normal vector (already done by addScaled if normal is used as direction)
				// Normalizing here is good if pi.normal is used elsewhere as unit vector
			} else {
				// If normal is too small, it's likely not a surface particle, so no surface tension.
				// pi.normal.set(0,0); // Optional: reset if not a surface particle.
			}

			// --- Gravity ---
			// F_gravity = mass * g, but SPH forces are often per unit mass (accelerations)
			// So, a_gravity = g. Then F_gravity = density * g (if using forces as density * acceleration).
			// Or, if forces are simply m*a, then F_gravity = m_i * g.
			// The code uses: pi.forces.v[1] += GRAVITY_ACCELERATION * pi.density;
			// This means forces are (density * acceleration).
			pi.forces.v[1] += this.GRAVITY_ACCELERATION * pi.density;

			// --- Point Damping (Velocity Damping) ---
			// F_damping = -damping_coeff * velocity_i
			// This helps stabilize the simulation and mimic energy loss.
			pi.forces.subScaled(pi.velocity, this.material.pointDamping * pi.density); // Scaled by density to fit force model
		}
	}
};

/**
 * Updates the scalar field for the Marching Squares algorithm.
 * This field represents the smoothed density across the grid, which Marching Squares
 * will use to draw an iso-surface (the fluid boundary).
 */
SPHSimulation.prototype.updateMarching = function () {
	// Iterate over the vertices of the Marching Squares grid
	// (ndivsY+1) x (ndivsX+1) points for ndivsY x ndivsX cells
	for (var y = 0; y <= this.ndivsY; y++) {
		for (var x = 0; x <= this.ndivsX; x++) {
			var currentGridPointDensity = 0;

			// Position of the current Marching Squares grid vertex in simulation units
			var gridPointX = x * this.gridSizeX;
			var gridPointY = y * this.gridSizeY;
			this.vaux.set(gridPointX, gridPointY); // Store grid point position in vaux

			// --- Find nearby SPH particles and sum their density contribution to this grid point ---
			// Similar to SPH density calculation, but from grid point to SPH particles
			var minCellX = Math.floor(
				(gridPointX - this.kernelRadius) / this.gridSizeX,
			);
			var minCellY = Math.floor(
				(gridPointY - this.kernelRadius) / this.gridSizeY,
			);
			var maxCellX = Math.floor(
				(gridPointX + this.kernelRadius) / this.gridSizeX,
			);
			var maxCellY = Math.floor(
				(gridPointY + this.kernelRadius) / this.gridSizeY,
			);

			if (minCellX < 0) minCellX = 0;
			if (minCellY < 0) minCellY = 0;
			if (maxCellX >= this.ndivsX) maxCellX = this.ndivsX - 1;
			if (maxCellY >= this.ndivsY) maxCellY = this.ndivsY - 1;

			for (var cellY = minCellY; cellY <= maxCellY; cellY++) {
				for (var cellX = minCellX; cellX <= maxCellX; cellX++) {
					var bucket = this.grid.buckets[cellY][cellX];
					for (var k = 0; k < bucket.count; k++) {
						var particleIndex = bucket.values[k];
						var p = this.particles[particleIndex];
						if (!p.alive) continue;

						// offset = gridPointPosition - particlePosition
						// Re-use a temporary vector (e.g. this.gradaux) to avoid modifying this.vaux
						var offsetToParticle = this.gradaux.copy(this.vaux).sub(p.position);
						var rSqr = offsetToParticle.magnitudeSqr();

						if (rSqr <= this.kernelRadiusSqr && rSqr > 1e-12) {
							var w = this.wPoly6(rSqr, offsetToParticle);
							currentGridPointDensity += this.material.mass * w;
						}
					}
				}
			}
			// --- End SPH particle density sum ---

			// Smoothly update the marching squares value (temporal smoothing / lerp)
			var prevMarchingValue = this.marching.values[y][x];
			// The 0.2 is a blending factor (alpha for lerp)
			this.marching.values[y][x] =
				prevMarchingValue + (currentGridPointDensity - prevMarchingValue) * 0.2;
		}
	}
};

/**
 * Integrates particle motion over `deltaTime` using calculated forces.
 * Also handles boundary collisions and inter-particle restitution.
 * This uses a semi-implicit Euler integration scheme.
 * @param {number} deltaTime - The time step for integration.
 */
SPHSimulation.prototype.integrate = function (deltaTime) {
	for (var i = 0; i < this.numParticles; i++) {
		var pi = this.particles[i];

		if (pi.alive) {
			// --- Symplectic Euler Integration ---
			// a = F / rho (since forces were density * acceleration)
			// v_new = v_old + a * dt
			// x_new = x_old + v_new * dt

			// Acceleration: a = F_total / density_i
			// Note: If pi.density is very low (e.g. isolated particle), acceleration can be huge.
			// Consider clamping density or acceleration if instability occurs.
			if (pi.density > 1e-6) {
				// Avoid division by zero or very small density
				// pi.acceleration.copy(pi.forces).div(pi.density); // If you had an explicit acceleration vector
				pi.velocity.addScaled(pi.forces, deltaTime / pi.density);
			}
			// else: velocity does not change due to internal/external forces if density is too low.

			pi.position.addScaled(pi.velocity, deltaTime);

			// --- Inter-particle Restitution (Overlap Resolution) ---
			// Apply accumulated corrective displacements from `updateInternalForces`.
			if (pi.restCount > 0) {
				// Average the restitution displacement and apply it.
				// `material.restitution` acts as a stiffness/strength for this correction.
				pi.position.addScaled(
					pi.restitution,
					this.material.restitution / pi.restCount,
				);
			}

			// --- Domain Boundary Collision ---
			// Using `this.radii` as the particle's collision radius.
			// Left boundary
			if (pi.position.v[0] < this.radii) {
				pi.position.v[0] = this.radii; // Clamp position
				if (pi.velocity.v[0] < 0) {
					// If moving into wall
					pi.velocity.v[0] *= -this.material.bouncyness; // Reverse and dampen velocity
				}
			}
			// Right boundary
			if (pi.position.v[0] > this.width - this.radii) {
				pi.position.v[0] = this.width - this.radii;
				if (pi.velocity.v[0] > 0) {
					pi.velocity.v[0] *= -this.material.bouncyness;
				}
			}
			// Bottom boundary (assuming Y is upwards, so checks against `height - radii` for top)
			// If Y is downwards (typical canvas), then this is the bottom boundary.
			// The gravity is positive Y, suggesting Y is downwards.
			if (pi.position.v[1] > this.height - this.radii) {
				pi.position.v[1] = this.height - this.radii;
				if (pi.velocity.v[1] > 0) {
					pi.velocity.v[1] *= -this.material.bouncyness;
				}
			}
			// Top boundary (missing, particles can fly off the top)
			if (pi.position.v[1] < this.radii) {
				// Assuming Y positive is downwards
				pi.position.v[1] = this.radii;
				if (pi.velocity.v[1] < 0) {
					pi.velocity.v[1] *= -this.material.bouncyness;
				}
			}
		}
	}
};

/**
 * Draws the current state of the simulation to the canvas.
 * Renders particles (optional) and the fluid surface using Marching Squares.
 */
SPHSimulation.prototype.draw = function () {
	this.context.save();
	this.context.scale(this.scaleX, this.scaleY); // Scale to simulation coordinates
	this.context.clearRect(0, 0, this.width, this.height); // Clear previous frame
	// Line width should be in *canvas* pixels, so scale it down if world coords are used
	this.context.lineWidth = 1.0 / Math.min(this.scaleX, this.scaleY);

	// --- Render individual particles (optional, for debugging or style) ---
	const RENDER_INDIVIDUAL_PARTICLES = false; // Toggle this
	if (RENDER_INDIVIDUAL_PARTICLES) {
		for (var i = 0; i < this.numParticles; i++) {
			var pi = this.particles[i];
			if (pi.alive) {
				// Color particles by density (example)
				// Hue: 180 (cyan) for low density, 0 (red) for high density.
				// Clamp density to avoid extreme hue values. Max expected density might be ~2*restDensity.
				let densityRatio = pi.density / (this.material.restDensity * 1.5);
				let hue = 180 - Math.min(densityRatio * 180, 180);
				this.context.fillStyle = HsvColor(hue, 100, 100);

				this.context.beginPath();
				// Render radius, e.g., this.radii / 4 for small dots
				this.context.arc(
					pi.position.v[0],
					pi.position.v[1],
					this.radii / 4,
					0,
					2 * Math.PI,
				);
				this.context.fill();
			}
		}
	}

	// --- Render Grid (optional, for debugging) ---
	const RENDER_GRID = false; // Toggle this
	if (RENDER_GRID) {
		this.context.strokeStyle = "rgba(200, 200, 200, 0.5)";
		for (var y = 0; y < this.ndivsY; y++) {
			// Corrected loop: ndivsY for y, ndivsX for x
			for (var x = 0; x < this.ndivsX; x++) {
				var bucket = this.grid.buckets[y][x]; // buckets are [y][x]
				if (bucket.count > 0) {
					// Only draw cells with particles
					var gx = x * this.gridSizeX;
					var gy = y * this.gridSizeY;
					this.context.beginPath();
					this.context.rect(gx, gy, this.gridSizeX, this.gridSizeY);
					this.context.stroke();
				}
			}
		}
	}

	// --- Render Marching Squares (fluid surface) ---
	this.marching.draw(this.context);

	this.context.restore();

	// Update prevPosition for all alive particles AFTER drawing and ALL calculations are done for this step
	for (var i = 0; i < this.numParticles; i++) {
		var pi = this.particles[i];
		if (pi.alive) {
			pi.prevPosition.copy(pi.position);
		}
	}
};

/**
 * The main simulation loop, called via `requestAnimationFrame`.
 * Manages particle spawning, updates physics, draws, and schedules the next frame.
 */
SPHSimulation.prototype.update = function () {
	// --- Particle Spawning ---
	// Gradually add particles up to a certain limit (e.g., 1/3 of total capacity).
	// This creates an "inflow" effect.
	if (this.numAlive < this.numParticles / 3) {
		var particle = this.particles[this.numAlive++]; // Get next inactive particle and increment numAlive
		particle.alive = true;
		// Spawn position and initial velocity
		particle.position.set(this.width / 5, this.height / 4);
		particle.velocity.set(Math.random() * 15 - 7.5, Math.random() * 10 - 5); // Random initial velocity
	}

	// --- Simulation Steps ---
	var updateStart = Date.now();
	this.updateNeighbors(); // 1. Rebuild spatial grid, reset per-step particle data
	this.updateDensities(); // 2. Calculate densities and pressures
	this.updateInternalForces(); // 3. Calculate SPH forces (pressure, viscosity, etc.)
	this.updateExternalForces(); // 4. Apply gravity, surface tension, damping
	this.updateMarching(); // 5. Update scalar field for Marching Squares
	this.integrate(this.deltaTime); // 6. Move particles, handle collisions
	var updateEnd = Date.now();

	// --- Drawing ---
	var drawStart = Date.now();
	this.draw();
	var drawEnd = Date.now();

	// --- Update Performance Info ---
	if (this.time) {
		this.time.innerHTML =
			"Physics: " +
			(updateEnd - updateStart) +
			"ms | Draw: " +
			(drawEnd - drawStart) +
			"ms";
	}

	// Schedule the next update loop.
	requestAnimationFrame(this.loopCallback);
};

//---------------------------------------------------
// MarchingSquares Class
//---------------------------------------------------

/**
 * Implements the Marching Squares algorithm to draw an iso-surface (e.g., fluid boundary)
 * from a 2D scalar field (typically density).
 * @constructor
 * @param {number} width - Width of the domain covered by Marching Squares (simulation units).
 * @param {number} height - Height of the domain (simulation units).
 * @param {number} ndivsX - Number of cells along X for the Marching Squares grid.
 * @param {number} ndivsY - Number of cells along Y for the Marching Squares grid.
 * @param {number} threshold - The iso-value to contour. Cells with values crossing this threshold will generate lines.
 * @param {string} color - The color to use for drawing the contour lines/fill.
 */
var MarchingSquares = function (
	width,
	height,
	ndivsX,
	ndivsY,
	threshold,
	color,
) {
	/** @type {number} Width of the Marching Squares domain. */
	this.width = width;
	/** @type {number} Height of the Marching Squares domain. */
	this.height = height;
	/** @type {number} Number of cells along X. */
	this.ndivsX = ndivsX;
	/** @type {number} Number of cells along Y. */
	this.ndivsY = ndivsY;

	/** @type {number} Width of a single Marching Squares cell. */
	this.gridSizeX = this.width / this.ndivsX;
	/** @type {number} Height of a single Marching Squares cell. */
	this.gridSizeY = this.height / this.ndivsY;

	/** @type {number} Iso-value for contouring. */
	this.threshold = threshold;
	/** @type {string} Color for rendering the contour. */
	this.color = color;
	/** @type {Array<Array<number>>} 2D array holding the scalar values at each grid vertex.
	 *  Dimensions are (ndivsY + 1) x (ndivsX + 1). */
	this.values = Array2D(this.ndivsX + 1, this.ndivsY + 1);

	// Lookup table for edge intersections based on cell corner states.
	// Each entry corresponds to a 4-bit code (corner3, corner2, corner1, corner0)
	// where bit is 1 if corner_value > threshold, 0 otherwise.
	// The value indicates which edges are intersected (bit 0: top, 1: right, 2: bottom, 3: left).
	/** @type {Array<number>} Lookup table for edge intersections. */
	this.lutEdges = [
		0x0, 0x9, 0x3, 0xa, 0x6, 0xf, 0x5, 0xc, 0xc, 0x5, 0xf, 0x6, 0xa, 0x3, 0x9,
		0x0,
	];

	// Lookup table for line segments to draw for each case.
	// Each entry is an array of vertex indices (0: top-mid, 1: right-mid, 2: bottom-mid, 3: left-mid)
	// defining the start and end points of line segments.
	/** @type {Array<Array<number>>} Lookup table for line segments. */
	this.lutSegments = [
		[],
		[0, 3],
		[1, 0],
		[1, 3],
		[2, 1],
		[2, 1, 0, 3],
		[2, 0],
		[2, 3], // Cases 0-7
		[3, 2],
		[0, 2],
		[1, 0, 3, 2],
		[1, 2],
		[3, 1],
		[0, 1],
		[3, 0],
		[], // Cases 8-15
	];

	/** @type {Array<Vector>} Temporary storage for interpolated vertices on cell edges. */
	this.tempVertices = [new Vector(), new Vector(), new Vector(), new Vector()];
	/** @type {number} Small epsilon value for floating point comparisons. */
	this.epsilon = 1e-6;
};

MarchingSquares.prototype = {
	/**
	 * Interpolates the position of the iso-contour on an edge between two vertices.
	 * @param {number} x1 - X-coordinate of the first vertex.
	 * @param {number} y1 - Y-coordinate of the first vertex.
	 * @param {number} x2 - X-coordinate of the second vertex.
	 * @param {number} y2 - Y-coordinate of the second vertex.
	 * @param {number} value1 - Scalar value at the first vertex.
	 * @param {number} value2 - Scalar value at the second vertex.
	 * @param {Vector} out - Vector to store the interpolated position.
	 */
	interpolate: function (x1, y1, x2, y2, value1, value2, out) {
		if (Math.abs(this.threshold - value1) < this.epsilon) {
			out.set(x1, y1); // Threshold is at vertex 1
		} else if (Math.abs(this.threshold - value2) < this.epsilon) {
			out.set(x2, y2); // Threshold is at vertex 2
		} else if (Math.abs(value1 - value2) < this.epsilon) {
			out.set(x1, y1); // Values are too close, pick one (or average)
			// This case might indicate threshold is not between values, or flat field.
			// Original code had (x2,y2), using (x1,y1) to be consistent with first check.
		} else {
			// Linear interpolation: P = P1 + mu * (P2 - P1)
			// where mu = (threshold - value1) / (value2 - value1)
			var mu = (this.threshold - value1) / (value2 - value1);
			out.set(x1 + mu * (x2 - x1), y1 + mu * (y2 - y1));
		}
	},

	/**
	 * Draws the Marching Squares contour onto the given canvas context.
	 * @param {CanvasRenderingContext2D} context - The rendering context to draw on.
	 */
	draw: function (context) {
		context.strokeStyle = this.color;
		context.fillStyle = this.color; // For filling the shape

		// Iterate over each cell in the Marching Squares grid
		for (var y = 0; y < this.ndivsY; y++) {
			for (var x = 0; x < this.ndivsX; x++) {
				// Cell corner coordinates (top-left of the cell)
				var minX = x * this.gridSizeX;
				var minY = y * this.gridSizeY;
				// Cell corner coordinates (bottom-right of the cell)
				var maxX = minX + this.gridSizeX;
				var maxY = minY + this.gridSizeY;

				// Scalar values at the four corners of the current cell
				// Corners: 0 (TL), 1 (TR), 2 (BR), 3 (BL)
				var value0 = this.values[y][x]; // Top-left
				var value1 = this.values[y][x + 1]; // Top-right
				var value2 = this.values[y + 1][x + 1]; // Bottom-right
				var value3 = this.values[y + 1][x]; // Bottom-left

				// Compute the 4-bit index for LUT based on whether corner values are above threshold
				var lutIndex = 0;
				if (value0 > this.threshold) lutIndex |= 1; // Bit 0 for corner 0
				if (value1 > this.threshold) lutIndex |= 2; // Bit 1 for corner 1
				if (value2 > this.threshold) lutIndex |= 4; // Bit 2 for corner 2
				if (value3 > this.threshold) lutIndex |= 8; // Bit 3 for corner 3

				// If cell is entirely inside or outside (index 0 or 15), no lines to draw for this cell.
				// lutEdges[0] and lutEdges[15] are 0x0, meaning no edges intersected.
				// lutSegments[0] and lutSegments[15] are [], meaning no segments.
				if (lutIndex === 0 || lutIndex === 15) {
					// If you want to fill entirely "inside" cells:
					// if (lutIndex === 15) { // All corners above threshold
					//     context.beginPath();
					//     context.rect(minX, minY, this.gridSizeX, this.gridSizeY);
					//     context.fill();
					// }
					continue;
				}

				var edges = this.lutEdges[lutIndex];
				var segments = this.lutSegments[lutIndex];

				if (segments.length > 0) {
					// Interpolate vertex positions on intersected edges
					// Vertex 0: Midpoint of top edge (v0-v1)
					if (edges & 1)
						this.interpolate(
							minX,
							minY,
							maxX,
							minY,
							value0,
							value1,
							this.tempVertices[0],
						);
					// Vertex 1: Midpoint of right edge (v1-v2)
					if (edges & 2)
						this.interpolate(
							maxX,
							minY,
							maxX,
							maxY,
							value1,
							value2,
							this.tempVertices[1],
						);
					// Vertex 2: Midpoint of bottom edge (v2-v3)
					if (edges & 4)
						this.interpolate(
							maxX,
							maxY,
							minX,
							maxY,
							value2,
							value3,
							this.tempVertices[2],
						);
					// Vertex 3: Midpoint of left edge (v3-v0)
					if (edges & 8)
						this.interpolate(
							minX,
							maxY,
							minX,
							minY,
							value3,
							value0,
							this.tempVertices[3],
						);

					// Render segments
					// For filling, we need to connect segments to form a polygon.
					// The current segment list might produce disjoint lines for ambiguous cases (5 and 10).
					// This simple drawing draws lines. For a filled polygon, more complex logic is needed
					// to ensure correct winding order, especially for ambiguous cases.
					// The provided lutSegments handles saddle points by drawing two separate lines.
					// To fill, one would typically resolve the ambiguity or draw a polygon that covers the "inside" area.

					context.beginPath();
					var startVert = this.tempVertices[segments[0]];
					context.moveTo(startVert.v[0], startVert.v[1]);

					for (var i = 1; i < segments.length; i++) {
						var currentVert = this.tempVertices[segments[i]];
						context.lineTo(currentVert.v[0], currentVert.v[1]);

						// For cases like 5 (0101) and 10 (1010), segments are [2,1,0,3] and [1,0,3,2] respectively.
						// These list 4 vertices. If segments.length is 4, it usually means two separate lines.
						// e.g., for case 5: line(v2, v1) and line(v0, v3).
						// The loop structure here draws one polyline.
						// To draw separate lines for ambiguous cases:
						if (segments.length === 4 && i === 1) {
							// After drawing the first segment (v_start to v_segments[1])
							context.stroke(); // Stroke the first line
							context.beginPath(); // Start a new path for the second line
							var nextStartVert = this.tempVertices[segments[2]];
							context.moveTo(nextStartVert.v[0], nextStartVert.v[1]);
						}
					}
					context.closePath(); // ClosePath connects last point to first, useful for filled shapes
					context.stroke(); // Stroke the line(s)
					context.fill();
					// Attempt to fill (might not be perfect for ambiguous cases without resolving them)
					// One common way to fill is to draw from cell edges to the contour and then along contour.
					// The current `fill()` will fill the polygon defined by the `lineTo` calls.
					// For cases like 5 and 10, this will fill two triangles.
					// For a robust fill, you might need a different segment handling or polygon construction.
					// context.fill();
				}
			}
		}
	},
};

//---------------------------------------------------
// HsvColor Utility Function
//---------------------------------------------------

/**
 * Converts HSV (Hue, Saturation, Value) color to an RGB string.
 * @param {number} h - Hue (0-360).
 * @param {number} s - Saturation (0-100).
 * @param {number} v - Value (0-100).
 * @returns {string} RGB color string in the format "rgb(r, g, b)".
 */
var HsvColor = function (h, s, v) {
	s = s / 100; // Normalize S and V to 0-1
	v = v / 100;

	var hi = Math.floor((h / 60) % 6);
	var f = h / 60 - hi;
	var p = v * (1 - s);
	var q = v * (1 - f * s);
	var t = v * (1 - (1 - f) * s);

	var r, g, b;

	switch (hi) {
		case 0:
			r = v;
			g = t;
			b = p;
			break;
		case 1:
			r = q;
			g = v;
			b = p;
			break;
		case 2:
			r = p;
			g = v;
			b = t;
			break;
		case 3:
			r = p;
			g = q;
			b = v;
			break;
		case 4:
			r = t;
			g = p;
			b = v;
			break;
		case 5:
			r = v;
			g = p;
			b = q;
			break;
		default:
			r = 0;
			g = 0;
			b = 0; // Should not happen
	}

	// Convert RGB from 0-1 to 0-255
	r = Math.min(255, Math.round(r * 255)); // Changed from 256 to 255 for correct range
	g = Math.min(255, Math.round(g * 255));
	b = Math.min(255, Math.round(b * 255));

	return "rgb(" + r + ", " + g + "," + b + ")";
};

//---------------------------------------------------
// requestAnimationFrame Polyfill
//---------------------------------------------------
/**
 * Provides a cross-browser `requestAnimationFrame`.
 * Binds to `window` to ensure correct `this` context.
 * @type {function(FrameRequestCallback): number}
 */
var requestAnimationFrame = window.requestAnimationFrame;
if (requestAnimationFrame) {
	requestAnimationFrame = requestAnimationFrame.bind(window);
} else {
	// Fallback for very old browsers (not recommended for smooth animation)
	console.warn(
		"requestAnimationFrame not supported, falling back to setTimeout.",
	);
	requestAnimationFrame = function (callback) {
		return window.setTimeout(callback, 1000 / 60);
	};
}

// Call main function when the DOM is ready
document.addEventListener("DOMContentLoaded", main);
