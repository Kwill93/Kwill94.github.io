"""Per-service details that sit on top of data/services.json (copy pulled from the live site)."""

# slug -> name, short line for cards, hero image, card image, quote-form option
SERVICES = [
    ("lawn-care", "Lawn Care", "Mowing, fertilization, weed control, aeration, seed, sod and irrigation.",
     "svc/lawn-care-5.webp", "lawn-stripes.webp", "Lawn/Turf Care"),
    ("landscaping", "Landscaping", "Custom design, new installs and full landscape makeovers.",
     "svc/new-construction.webp", "mulch-bed-trees.webp", "Landscaping"),
    ("hardscaping", "Hardscaping", "Patios, walkways, retaining walls, fire pits and outdoor kitchens.",
     "svc/img-9272.webp", "firepit.webp", "Patio/Outdoor Living"),
    ("decks-pergolas-gazebos", "Decks, Pergolas & Gazebos", "Custom-built structures for shade, style and outdoor living.",
     "svc/patio-pergola-4.webp", "svc/patio-pergola-2.webp", "Patio/Outdoor Living"),
    ("turf-care", "Turf Care", "Lawn health analysis, weed control, overseeding and pest management.",
     "svc/lawn-care-4.webp", "svc/lawn-care.webp", "Lawn/Turf Care"),
    ("landscape-lighting", "Landscape Lighting", "Path, patio, accent and architectural lighting on low-voltage LED.",
     "svc/2025-06-outdoor-lighting.webp", "svc/outdoor-lighting-1.webp", "Outdoor Lighting"),
    ("holiday-lighting", "Holiday Lighting", "Custom Christmas light design, installation, maintenance and removal.",
     "svc/2026-08-outdoor-lighting.webp", "svc/lighting-solutions-indianapolis-4.webp", "Outdoor Lighting"),
    ("maintenance", "Maintenance", "Year-round cleanups, pruning, mulch, tree work and hardscape upkeep.",
     "svc/mulch-bed.webp", "svc/mulch-bed.webp", "Property Maintenance"),
    ("estate-management", "Estate Management", "Complete, ongoing care for larger homes and estates.",
     "svc/lawn-mowing.webp", "svc/lawn-care-4.webp", "Property Maintenance"),
]

# Short, scannable H1 subtitles (the live site's H2s are long SEO lines)
TAGLINES = {
    "lawn-care": "Green, lush lawns made easy, with expert fertilization, mowing, aeration and maintenance across Indianapolis.",
    "landscaping": "Custom landscape design, construction, makeovers and installs for elegant outdoor living.",
    "hardscaping": "Beautiful, functional hardscapes and outdoor living spaces, built to last Indiana seasons.",
    "decks-pergolas-gazebos": "Transform your outdoor living with custom decks, pergolas and gazebos.",
    "turf-care": "Transform your lawn into a lush, vibrant oasis.",
    "landscape-lighting": "Enjoy your yard long after the sun goes down.",
    "holiday-lighting": "Spread holiday cheer without the hassle, with custom displays installed and removed for you.",
    "maintenance": "Professional lawn and landscape maintenance you can trust, all year round.",
    "estate-management": "Expert estate management that keeps your property's curb appeal extraordinary.",
}

# The live holiday page has no service blocks or photos; this mirrors its copy.
HOLIDAY = {
    "intro": [
        "At Fine Touch Services, we specialize in creating stunning, custom Christmas light displays that will make your home the talk of the neighborhood. Let us handle the installation, so you can focus on what truly matters: enjoying the season with family and friends.",
    ],
    "sections": [
        {"title": "Expert Installation", "img": "assets/img/svc/lighting-solutions-indianapolis-4.webp",
         "text": "Our experienced team ensures a safe and efficient installation, taking care of every detail from start to finish."},
        {"title": "Custom Designs", "img": "assets/img/svc/2026-08-outdoor-lighting.webp",
         "text": "We work with you to create a personalized lighting display that reflects your style and enhances your home's beauty."},
        {"title": "Stress-Free Experience", "img": "assets/img/svc/outdoor-lighting-1.webp",
         "text": "Enjoy peace of mind with our full-service approach. We handle everything from design and installation to maintenance and removal."},
    ],
    "steps": [
        ("Schedule a consultation", "Contact us for a free consultation to talk through your vision and preferences."),
        ("Get a custom quote", "We'll provide a detailed estimate based on your unique design."),
        ("We install", "Our professional team handles the installation so everything is perfect for the season."),
        ("Enjoy the glow", "Revel in your beautifully lit home and the compliments from friends and neighbors."),
    ],
}

WHY = [
    ("Expertise & experience", "Years of landscape design and construction experience, for projects of any size and complexity."),
    ("Customization", "Tailored solutions that suit your specific requirements and budget."),
    ("Quality assurance", "A commitment to quality and attention to detail on every project."),
    ("Customer satisfaction", "We work diligently to bring your dream landscape to life."),
]
