const {
  generateErrorResponse,
  generateResponse,
} = require("../../helper/response");
const { HolidayPackage } = require("../../models/holidaysPackage");
const { hotelCollection } = require("../../models/hotel");
const { vehicleCollection } = require("../../models/vehicle");
const Joi = require("joi");
const uploadToSupabase = require("../../utils/uploadToSupabase");

const {
  writeLog,
} = require("../../utils/debugLogger");

const {
  calculateRecommendedPackagePrice,
} = require("../../utils/packagePricingCalculator");

const updateHolidayPackage = async (req, res) => {
  try {
    const {
      _id,
      objectType,
      packageName,
      days,
      nights,
      selectType,
      uniqueId,
      packageType,
      destinationCity,
      highlights,
      createPilgrimage,
      displayHomepage,
      recommendedPackage,
      roomLimit,
      partialPayment,
      partialPaymentDueDays,
      partialPaymentPercentage,
      cancellationPolicyType,
      refundablePercentage,
      refundableDays,
      refundableTerms,
      include,
      exclude,
      basePrice,
      priceMarkup,
      inflatedPercentage,
      active,
      vehicles,
      availableVehicle,
      startCity,
      itinerary,
    } = req.body;

    // Validate _id is provided
    if (!_id) {
      return res
        .status(400)
        .json(
          generateErrorResponse("Validation Error", "_id is required for update")
        );
    }

    // Find existing package
    const existingPackage = await HolidayPackage.findById(_id);
    if (!existingPackage) {
      return res
        .status(404)
        .json(generateErrorResponse("Not Found", "Package not found"));
    }

    // Parse JSON fields if they're strings
    let parsedItinerary = itinerary;
    let parsedDestinationCity = destinationCity;
    let parsedVehicles = vehicles || availableVehicle;

    try {
      if (typeof itinerary === "string") {
        parsedItinerary = JSON.parse(itinerary);
      }
      if (typeof destinationCity === "string") {
        parsedDestinationCity = JSON.parse(destinationCity);
      }
      if (typeof parsedVehicles === "string") {
        parsedVehicles = JSON.parse(parsedVehicles);
      }

    } catch (parseError) {
      return res
        .status(400)
        .json(
          generateErrorResponse(
            "Validation Error",
            "Invalid JSON format in itinerary, destinationCity, or vehicles"
          )
        );
    }

    console.log(
      "parsedVehicles AFTER PARSE:",
      JSON.stringify(parsedVehicles, null, 2)
    );

    writeLog({
      type: "parsedVehicles AFTER PARSE",
      body: JSON.stringify(parsedVehicles, null, 2),
    });

    // Validate vehicles if provided
    if (parsedVehicles && Array.isArray(parsedVehicles)) {
      for (const v of parsedVehicles) {
        if (v.vehicle_id) {
          const existingVehicle = await vehicleCollection.findById(v.vehicle_id);
          if (!existingVehicle) {
            return res
              .status(404)
              .json(
                generateErrorResponse(
                  "Invalid Vehicle ID",
                  `Vehicle with ID ${v.vehicle_id} does not exist`
                )
              );
          }
        }
      }
    }

    // ============================================================
    // VALIDATE ITINERARY FOR RECOMMENDED PRICING
    // ============================================================

    // Hotels no longer need to be configured in item.hotels.
    // Recommended pricing searches the Hotel collection by city
    // and state instead.
    //
    // Keep the existing stay-day behavior. Only validate city
    // and state when a new itinerary is provided.

    if (parsedItinerary && Array.isArray(parsedItinerary)) {
      for (const item of parsedItinerary) {
        if (!item.stay) {
          continue;
        }

        const city =
          typeof item.city === "object"
            ? item.city?.name
            : item.city;

        const state =
          typeof item.state === "object"
            ? item.state?.name
            : item.state;

        if (
          !String(city || "").trim() ||
          !String(state || "").trim()
        ) {
          return res.status(400).json(
            generateErrorResponse(
              "Validation Error",
              `City and state are required for stay day ${item.dayNo ?? "unknown"}`
            )
          );
        }
      }
    }

    // Handle file uploads
    // ===================================
    // HANDLE FILES
    // ===================================

    const themeFile =
      req.files?.themeImg?.[0];

    const additionalFiles =
      req.files?.files || [];

    const convertPath = path =>
      path
        .replace(/\\/g, "/")
        .replace("public/", "");

    // THEME IMAGE

    if (themeFile) {

      let themeImgPath;

      try {

        themeImgPath =
          await uploadToSupabase(
            themeFile.path,
            themeFile.originalname,
            "holiday/theme"
          );

      } catch (err) {

        themeImgPath =
          `https://sarvatrah-backend.onrender.com/public/${convertPath(themeFile.path)}`;
      }

      existingPackage.themeImg = {

        filename:
          themeFile.filename,

        path:
          themeImgPath,

        mimetype:
          themeFile.mimetype,
      };
    }

    // GALLERY IMAGES

    if (additionalFiles.length) {

      const uploadedImages = [];

      for (const file of additionalFiles) {

        let fileUrl;

        try {

          fileUrl =
            await uploadToSupabase(
              file.path,
              file.originalname,
              "holiday/gallery"
            );

        } catch (err) {

          fileUrl =
            `https://sarvatrah-backend.onrender.com/public/${convertPath(file.path)}`;
        }

        uploadedImages.push({

          filename:
            file.filename,

          path:
            fileUrl,

          mimetype:
            file.mimetype,
        });
      }

      existingPackage.images = [

        ...(existingPackage.images || []),

        ...uploadedImages,
      ];
    }

    // ===================================
    // PRESERVE EXISTING PACKAGE VEHICLE IMAGES
    // ===================================

    if (Array.isArray(parsedVehicles)) {
      parsedVehicles = parsedVehicles.map((vehicle, index) => {
        const existingVehicleAtIndex =
          existingPackage.availableVehicle?.[index];

        const existingVehicleById =
          existingPackage.availableVehicle?.find(
            (item) =>
              item.vehicle_id &&
              vehicle.vehicle_id &&
              String(item.vehicle_id) === String(vehicle.vehicle_id)
          );

        const previousVehicle =
          existingVehicleAtIndex &&
            String(existingVehicleAtIndex.vehicle_id || "") ===
            String(vehicle.vehicle_id || "")
            ? existingVehicleAtIndex
            : existingVehicleById;

        return {
          ...vehicle,
          images: previousVehicle?.images
            ? previousVehicle.images.map((image) => ({
              filename: image.filename,
              path: image.path,
              mimetype: image.mimetype,
            }))
            : [],
        };
      });
    }


    // ===================================
    // VEHICLE IMAGE UPLOAD TO SUPABASE
    // SAVE IMAGES AGAINST HOLIDAY PACKAGE
    // ===================================

    const vehicleImageFiles = req.files?.vehicleImages || [];

    const rawVehicleIndexes = req.body.vehicleImageIndex;

    const vehicleImageIndexes =
      rawVehicleIndexes === undefined
        ? []
        : Array.isArray(rawVehicleIndexes)
          ? rawVehicleIndexes
          : [rawVehicleIndexes];

    if (vehicleImageFiles.length > 0) {
      // Every uploaded image must have a corresponding vehicle index.
      if (vehicleImageFiles.length !== vehicleImageIndexes.length) {
        return res.status(400).json(
          generateErrorResponse(
            "Validation Error",
            "Each vehicle image must have a corresponding vehicleImageIndex"
          )
        );
      }

      if (!Array.isArray(parsedVehicles)) {
        return res.status(400).json(
          generateErrorResponse(
            "Validation Error",
            "Available vehicles must be provided when uploading vehicle images"
          )
        );
      }

      // Preserve existing images for vehicles already attached to this package.
      // This is important because parsedVehicles comes from the frontend payload,
      // which may not contain the previously uploaded image URLs.
      parsedVehicles = parsedVehicles.map((vehicle, index) => {
        const existingVehicleAtIndex =
          existingPackage.availableVehicle?.[index];

        const existingVehicleById =
          existingPackage.availableVehicle?.find(
            (item) =>
              item.vehicle_id &&
              vehicle.vehicle_id &&
              String(item.vehicle_id) === String(vehicle.vehicle_id)
          );

        const previousVehicle =
          existingVehicleAtIndex &&
            String(existingVehicleAtIndex.vehicle_id || "") ===
            String(vehicle.vehicle_id || "")
            ? existingVehicleAtIndex
            : existingVehicleById;

        return {
          ...vehicle,
          images: previousVehicle?.images
            ? previousVehicle.images.map((image) => ({
              filename: image.filename,
              path: image.path,
              mimetype: image.mimetype,
            }))
            : [],
        };
      });

      // Process every uploaded vehicle image.
      for (let i = 0; i < vehicleImageFiles.length; i++) {
        const vehicleImageFile = vehicleImageFiles[i];
        const vehicleImageIndex = Number(vehicleImageIndexes[i]);

        // Validate the vehicle index.
        if (
          !Number.isInteger(vehicleImageIndex) ||
          vehicleImageIndex < 0 ||
          vehicleImageIndex >= parsedVehicles.length
        ) {
          return res.status(400).json(
            generateErrorResponse(
              "Validation Error",
              `Invalid vehicleImageIndex at image ${i + 1}`
            )
          );
        }

        const selectedVehicle = parsedVehicles[vehicleImageIndex];

        if (!selectedVehicle?.vehicle_id) {
          return res.status(400).json(
            generateErrorResponse(
              "Validation Error",
              `No vehicle ID found at index ${vehicleImageIndex}`
            )
          );
        }

        // Upload the image to Supabase.
        const vehicleImageUrl = await uploadToSupabase(
          vehicleImageFile.path,
          vehicleImageFile.originalname,
          "vehicles"
        );

        if (
          typeof vehicleImageUrl !== "string" ||
          !vehicleImageUrl.startsWith("https://")
        ) {
          throw new Error(
            `Vehicle image upload failed for vehicle ${selectedVehicle.vehicle_id}`
          );
        }

        // Create the package-specific image object.
        const vehicleImageObject = {
          filename:
            vehicleImageFile.filename || vehicleImageFile.originalname,
          path: vehicleImageUrl,
          mimetype: vehicleImageFile.mimetype,
        };

        // Save the image inside the selected vehicle of this package.
        if (!Array.isArray(selectedVehicle.images)) {
          selectedVehicle.images = [];
        }

        selectedVehicle.images.push(vehicleImageObject);

        console.log("Package vehicle image uploaded successfully:", {
          packageId: existingPackage._id,
          vehicleId: selectedVehicle.vehicle_id,
          vehicleImageIndex,
          imageUrl: vehicleImageUrl,
          imageNumber: i + 1,
        });

        writeLog({
          type: "Package vehicle image uploaded to Supabase",
          body: JSON.stringify({
            packageId: existingPackage._id,
            vehicleId: selectedVehicle.vehicle_id,
            vehicleImageIndex,
            imageUrl: vehicleImageUrl,
            imageNumber: i + 1,
          }),
        });
      }
    }


    // Update fields (only if provided)
    if (objectType !== undefined) existingPackage.objectType = objectType;
    if (packageName !== undefined) existingPackage.packageName = packageName;
    if (days !== undefined || nights !== undefined) {
      existingPackage.packageDuration = {
        days: days !== undefined ? parseInt(days) : existingPackage.packageDuration.days,
        nights: nights !== undefined ? parseInt(nights) : existingPackage.packageDuration.nights,
      };
    }
    if (selectType !== undefined) existingPackage.selectType = selectType;
    if (uniqueId !== undefined) existingPackage.uniqueId = uniqueId;
    if (packageType !== undefined) existingPackage.packageType = packageType;
    if (parsedDestinationCity !== undefined) existingPackage.destinationCity = parsedDestinationCity;
    if (highlights !== undefined) existingPackage.highlights = highlights;
    if (createPilgrimage !== undefined) existingPackage.createPilgrimage = createPilgrimage === "true" || createPilgrimage === true;
    if (displayHomepage !== undefined) existingPackage.displayHomepage = displayHomepage === "true" || displayHomepage === true;
    if (recommendedPackage !== undefined) existingPackage.recommendedPackage = recommendedPackage === "true" || recommendedPackage === true;
    if (roomLimit !== undefined) existingPackage.roomLimit = parseInt(roomLimit);
    if (partialPayment !== undefined) existingPackage.partialPayment = partialPayment === "true" || partialPayment === true;
    if (partialPaymentDueDays !== undefined) existingPackage.partialPaymentDueDays = parseInt(partialPaymentDueDays);
    if (partialPaymentPercentage !== undefined) existingPackage.partialPaymentPercentage = parseFloat(partialPaymentPercentage);
    if (cancellationPolicyType !== undefined) existingPackage.cancellationPolicyType = cancellationPolicyType;
    if (refundablePercentage !== undefined) existingPackage.refundablePercentage = parseFloat(refundablePercentage);
    if (refundableDays !== undefined) existingPackage.refundableDays = parseInt(refundableDays);
    if (refundableTerms !== undefined) existingPackage.refundableTerms = refundableTerms;
    if (include !== undefined) existingPackage.include = include;
    if (exclude !== undefined) existingPackage.exclude = exclude;
    // if (basePrice !== undefined) existingPackage.basePrice = parseFloat(basePrice);
    if (priceMarkup !== undefined) existingPackage.priceMarkup = parseFloat(priceMarkup);
    if (inflatedPercentage !== undefined) existingPackage.inflatedPercentage = parseFloat(inflatedPercentage);
    if (active !== undefined) existingPackage.active = active === "true" || active === true;
    if (startCity !== undefined) existingPackage.startCity = startCity;

    if (parsedItinerary !== undefined) {
      existingPackage.itinerary = parsedItinerary;
    }

    if (Array.isArray(parsedVehicles)) {
      // Save vehicle pricing separately.
      existingPackage.vehiclePrices = parsedVehicles;

      // Save package-specific vehicle images and details.
      existingPackage.availableVehicle = parsedVehicles;
    }

    // ===================================
    // RECALCULATE PACKAGE COST
    // ===================================

    console.log(
      "parsedVehicles:",
      JSON.stringify(parsedVehicles, null, 2)
    );

    writeLog({
      type: "parsedVehicles",
      body: JSON.stringify(parsedVehicles, null, 2),
    });

    console.log(
      "vehiclePrices before calc:",
      JSON.stringify(
        existingPackage.vehiclePrices,
        null,
        2
      )
    );

    writeLog({
      type: "vehiclePrices before calc",
      body: JSON.stringify(
        existingPackage.vehiclePrices,
        null,
        2
      )
    });

    console.log(
      "itinerary before calc:",
      JSON.stringify(
        existingPackage.itinerary,
        null,
        2
      )
    );

    writeLog({
      type: "itinerary before calc",
      body: JSON.stringify(
        existingPackage.itinerary,
        null,
        2
      )
    });

    console.log(
      "recommendedPricing calc input:",
      {
        hotels:
          existingPackage.itinerary,
        vehicles:
          existingPackage.vehiclePrices,
        inflation:
          existingPackage.inflatedPercentage,
      }
    );

    writeLog({
      type: "recommendedPricing calc input:",
      body: {
        hotels:
          existingPackage.itinerary,
        vehicles:
          existingPackage.vehiclePrices,
        inflation:
          existingPackage.inflatedPercentage,
      }
    });

    const pricing =
      await calculateRecommendedPackagePrice(
        existingPackage.itinerary,
        existingPackage.vehiclePrices,
        existingPackage.priceMarkup,
        existingPackage.inflatedPercentage
      );

    existingPackage.recommendedPricing =
      pricing;

    existingPackage.basePrice =
      pricing.finalCost;

    // ===================================
    // SAVE
    // ===================================

    const updatedPackage =
      await existingPackage.save();

    return res
      .status(200)
      .json(
        generateResponse(
          true,
          "Holiday Package updated successfully",
          updatedPackage
        )
      );
  } catch (error) {
    console.error("Update Holiday Package API Error:", error);
    return res
      .status(500)
      .json(generateErrorResponse("Internal Server Error", error.message));
  }
};

module.exports = { updateHolidayPackage };
