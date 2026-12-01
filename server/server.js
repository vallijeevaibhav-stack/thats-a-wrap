const express = require("express");
const cors = require("cors");
require("dotenv").config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

async function tmdbFetch(endpoint) {
    const url = `https://api.themoviedb.org/3${endpoint}`;

    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            const response = await fetch(url, {
                headers: {
                    Authorization: `Bearer ${process.env.TMDB_ACCESS_TOKEN}`,
                    accept: "application/json"
                }
            });

            if (response.ok) {
                return await response.json();
            }

            if (response.status === 429 || response.status >= 500) {
                if (attempt < 3) {
                    await new Promise(resolve =>
                        setTimeout(resolve, 1000 * attempt)
                    );
                    continue;
                }
            }

            throw new Error(`TMDB error: ${response.status}`);
        } catch (error) {
            if (attempt === 3) {
                throw error;
            }

            console.log(`TMDB request attempt ${attempt} failed. Retrying...`);

            await new Promise(resolve =>
                setTimeout(resolve, 1000 * attempt)
            );
        }
    }
}

// Home
app.get("/", (req, res) => {
    res.send("That's a Wrap! Backend is running 🎬");
});

// Health check
app.get("/api/health", (req, res) => {
    res.json({
        status: "OK",
        message: "Server is working!"
    });
});

// Popular movies by language
app.get("/api/movies/popular", async (req, res) => {
    try {
        const language = req.query.language || "ta";
        const page = req.query.page || 1;

        const data = await tmdbFetch(
            `/discover/movie?language=en-US&sort_by=popularity.desc&with_original_language=${language}&page=${page}&include_adult=false`
        );

        res.json({
            language,
            page: data.page,
            total_pages: data.total_pages,
            total_results: data.total_results,
            movies: data.results.map(movie => ({
                id: movie.id,
                title: movie.title,
                original_title: movie.original_title,
                release_date: movie.release_date,
                popularity: movie.popularity,
                vote_average: movie.vote_average,
                vote_count: movie.vote_count,
                poster_path: movie.poster_path
            }))
        });

    } catch (error) {
        console.error(error.message);
        res.status(500).json({ error: "Could not fetch movies" });
    }
});

// Cast and crew for a movie
app.get("/api/movies/:id/credits", async (req, res) => {
    try {
        const movieId = req.params.id;

        if (!/^\d+$/.test(movieId)) {
            return res.status(400).json({ error: "Invalid movie ID" });
        }

        const data = await tmdbFetch(`/movie/${movieId}/credits`);

        res.json({
            movie_id: movieId,
            cast: data.cast.map(person => ({
                id: person.id,
                name: person.name,
                character: person.character,
                order: person.order,
                profile_path: person.profile_path
            })),
            crew: data.crew.map(person => ({
                id: person.id,
                name: person.name,
                department: person.department,
                job: person.job,
                profile_path: person.profile_path
            }))
        });

    } catch (error) {
        console.error(error.message);
        res.status(500).json({ error: "Could not fetch credits" });
    }
});

// Find movies connected through shared cast or selected crew
app.get("/api/movies/:id/connections", async (req, res) => {
    try {
        const movieId = req.params.id;
        const language = req.query.language || "ta";

        if (!/^\d+$/.test(movieId)) {
            return res.status(400).json({ error: "Invalid movie ID" });
        }

        const sourceCredits = await tmdbFetch(`/movie/${movieId}/credits`);

        const sourcePeople = [
            ...sourceCredits.cast.slice(0, 30),
            ...sourceCredits.crew.filter(person =>
                ["Director", "Writer", "Screenplay", "Original Music Composer"].includes(person.job)
            )
        ];

        const sourcePeopleMap = new Map(
            sourcePeople.map(person => [person.id, person])
        );

        const popularData = await tmdbFetch(
            `/discover/movie?language=en-US&sort_by=popularity.desc&with_original_language=${language}&page=1&include_adult=false`
        );

        const candidates = popularData.results
            .filter(movie => movie.id !== Number(movieId))
            .slice(0, 5);

        const connectedMovies = [];

        // Process movies one at a time to avoid too many simultaneous requests
        for (const movie of candidates) {
            const credits = await tmdbFetch(`/movie/${movie.id}/credits`);

            const people = [
                ...credits.cast.slice(0, 30),
                ...credits.crew.filter(person =>
                    ["Director", "Writer", "Screenplay", "Original Music Composer"].includes(person.job)
                )
            ];

            const sharedPeople = people
                .filter(person => sourcePeopleMap.has(person.id))
                .map(person => {
                    const sourcePerson = sourcePeopleMap.get(person.id);

                    return {
                        id: person.id,
                        name: person.name,
                        connection_type: person.job || "Actor",
                        source_role: sourcePerson.character || sourcePerson.job || "",
                        target_role: person.character || person.job || ""
                    };
                });

            if (sharedPeople.length > 0) {
                connectedMovies.push({
                    movie: {
                        id: movie.id,
                        title: movie.title,
                        release_date: movie.release_date,
                        poster_path: movie.poster_path
                    },
                    shared_people: sharedPeople
                });
            }
        }

        res.json({
            source_movie_id: Number(movieId),
            language,
            connections_found: connectedMovies.length,
            connections: connectedMovies
        });

    } catch (error) {
        console.error("Connection search error:", error.message);
        console.error("Cause:", error.cause?.message || "No additional cause");
        res.status(500).json({ error: "Could not find movie connections" });
    }
});

// Find a connection chain between two movies
app.get("/api/game/chain", async (req, res) => {
    try {
        const startId = req.query.start;
        const targetId = req.query.target;
        const language = req.query.language || "ta";

        if (!startId || !targetId || !/^\d+$/.test(startId) || !/^\d+$/.test(targetId)) {
            return res.status(400).json({
                error: "Provide valid start and target movie IDs"
            });
        }

        if (startId === targetId) {
            return res.json({
                found: true,
                chain: [],
                message: "Start and target movies are the same."
            });
        }

        // Get a limited pool of popular movies in the chosen language
        const popularData = await tmdbFetch(
            `/discover/movie?language=en-US&sort_by=popularity.desc&with_original_language=${language}&page=1&include_adult=false`
        );

        const pool = popularData.results.slice(0, 3);

        // Ensure both selected movies are included
        const movieMap = new Map(pool.map(movie => [movie.id, movie]));

        if (!movieMap.has(Number(startId))) {
            movieMap.set(Number(startId), { id: Number(startId), title: "Start Movie" });
        }

        if (!movieMap.has(Number(targetId))) {
            movieMap.set(Number(targetId), { id: Number(targetId), title: "Target Movie" });
        }

        const movies = [...movieMap.values()];

        // Fetch actual titles for the selected start and target movies
        for (const selectedId of [Number(startId), Number(targetId)]) {
            try {
                const details = await tmdbFetch(`/movie/${selectedId}`);
                const movie = movieMap.get(selectedId);

                if (movie) {
                    movie.title = details.title;
                    movie.release_date = details.release_date;
                    movie.poster_path = details.poster_path;
                }
            } catch (error) {
                console.log(`Could not fetch title for movie ${selectedId}:`, error.message);
            }
        }

        const creditsMap = new Map();

        // Fetch credits sequentially to reduce request failures
        for (const movie of movies) {
            const credits = await tmdbFetch(`/movie/${movie.id}/credits`);

            const people = [
                ...credits.cast.slice(0, 30).map(person => ({
                    id: person.id,
                    name: person.name,
                    role: person.character || "Actor"
                })),
                ...credits.crew.filter(person =>
                    ["Director", "Writer", "Screenplay", "Original Music Composer"].includes(person.job)
                ).map(person => ({
                    id: person.id,
                    name: person.name,
                    role: person.job
                }))
            ];

            creditsMap.set(movie.id, people);
        }

        // Build movie-to-movie connections
        const graph = new Map();
        const movieDetails = new Map(movies.map(movie => [movie.id, movie]));
        const peopleDetails = new Map();

        for (const movie of movies) {
            graph.set(movie.id, []);
        }

        for (let i = 0; i < movies.length; i++) {
            for (let j = i + 1; j < movies.length; j++) {
                const movieA = movies[i];
                const movieB = movies[j];

                const peopleA = creditsMap.get(movieA.id);
                const peopleB = creditsMap.get(movieB.id);

                const peopleBMap = new Map(peopleB.map(person => [person.id, person]));

                const sharedPeople = peopleA
                    .filter(person => peopleBMap.has(person.id))
                    .filter(person => {
                        const other = peopleBMap.get(person.id);
                        peopleDetails.set(person.id, {
                            id: person.id,
                            name: person.name
                        });
                        return other;
                    });

                if (sharedPeople.length > 0) {
                    graph.get(movieA.id).push({
                        movieId: movieB.id,
                        person: sharedPeople[0]
                    });

                    graph.get(movieB.id).push({
                        movieId: movieA.id,
                        person: sharedPeople[0]
                    });
                }
            }
        }

        // Breadth-first search (BFS) for the shortest movie connection
        const queue = [Number(startId)];
        const visited = new Set([Number(startId)]);
        const previous = new Map();

        let found = false;

        while (queue.length > 0) {
            const current = queue.shift();

            if (current === Number(targetId)) {
                found = true;
                break;
            }

            for (const edge of graph.get(current) || []) {
                if (!visited.has(edge.movieId)) {
                    visited.add(edge.movieId);
                    previous.set(edge.movieId, {
                        from: current,
                        person: edge.person
                    });
                    queue.push(edge.movieId);
                }
            }
        }

        let chain = [];

        if (found) {
            const path = [];
            let current = Number(targetId);

            while (current !== Number(startId)) {
                const step = previous.get(current);
                if (!step) break;

                path.push({
                    movieId: current,
                    person: step.person,
                    fromMovieId: step.from
                });

                current = step.from;
            }

            path.reverse();

            chain.push({
                type: "movie",
                id: Number(startId),
                title: movieDetails.get(Number(startId))?.title || "Start Movie"
            });

            for (const step of path) {
                chain.push({
                    type: "person",
                    id: step.person.id,
                    name: step.person.name
                });

                chain.push({
                    type: "movie",
                    id: step.movieId,
                    title: movieDetails.get(step.movieId)?.title || "Movie"
                });
            }
        }

        res.json({
            found,
            language,
            start_id: Number(startId),
            target_id: Number(targetId),
            movies_checked: movies.length,
            chain_length: found ? (chain.length - 1) / 2 : null,
            chain,
            message: found
                ? "Connection chain found!"
                : "No connection found in the current movie pool."
        });

    } catch (error) {
        console.error("Chain search error:", error.message);
        console.error("Cause:", error.cause?.message || "No additional cause");
        res.status(500).json({ error: "Could not find connection chain" });
    }
});

// Generate a new random game
app.get("/api/game/new", async (req, res) => {
    try {
        const language = req.query.language || "ta";

        const discoverEndpoint = language === "all"
            ? "/discover/movie?language=en-US&sort_by=popularity.desc&page=1&include_adult=false"
            : `/discover/movie?language=en-US&sort_by=popularity.desc&with_original_language=${language}&page=1&include_adult=false`;

        const data = await tmdbFetch(discoverEndpoint);

        const movies = data.results.filter(movie => movie.poster_path);

        if (movies.length < 2) {
            return res.status(404).json({
                error: "Not enough movies available for this language"
            });
        }

        // Pick two random movies from the first 20 popular movies
        const pool = movies.slice(0, Math.min(20, movies.length));

        const startIndex = Math.floor(Math.random() * pool.length);
        let targetIndex = Math.floor(Math.random() * pool.length);

        while (targetIndex === startIndex) {
            targetIndex = Math.floor(Math.random() * pool.length);
        }

        const start = pool[startIndex];
        const target = pool[targetIndex];

        res.json({
            language,
            start: {
                id: start.id,
                title: start.title,
                release_date: start.release_date,
                poster_path: start.poster_path
            },
            target: {
                id: target.id,
                title: target.title,
                release_date: target.release_date,
                poster_path: target.poster_path
            }
        });

    } catch (error) {
        console.error("New game error:", error.message);
        res.status(500).json({ error: "Could not generate a new game" });
    }
});

// Get all movies associated with a selected cast or crew member
app.get("/api/person/:id/movies", async (req, res) => {
    try {
        const personId = req.params.id;

        if (!/^\d+$/.test(personId)) {
            return res.status(400).json({ error: "Invalid person ID" });
        }

        const data = await tmdbFetch(`/person/${personId}/movie_credits`);

        const movieMap = new Map();

        for (const movie of data.cast || []) {
            movieMap.set(movie.id, {
                id: movie.id,
                title: movie.title,
                release_date: movie.release_date,
                poster_path: movie.poster_path,
                original_language: movie.original_language,
                roles: [movie.character || "Actor"],
                credit_type: "cast"
            });
        }

        for (const movie of data.crew || []) {
            if (movieMap.has(movie.id)) {
                const existing = movieMap.get(movie.id);
                existing.roles.push(movie.job || movie.department || "Crew");
                existing.credit_type = "cast and crew";
            } else {
                movieMap.set(movie.id, {
                    id: movie.id,
                    title: movie.title,
                    release_date: movie.release_date,
                    poster_path: movie.poster_path,
                    original_language: movie.original_language,
                    roles: [movie.job || movie.department || "Crew"],
                    credit_type: "crew"
                });
            }
        }

        const movies = [...movieMap.values()].sort((a, b) =>
            (b.release_date || "").localeCompare(a.release_date || "")
        );

        res.json({
            person_id: Number(personId),
            total_movies: movies.length,
            movies
        });

    } catch (error) {
        console.error("Person movies error:", error.message);
        res.status(500).json({ error: "Could not fetch person's movies" });
    }
});

// Start server
app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});
